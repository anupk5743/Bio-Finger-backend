import http from 'http';
import https from 'https';
import { URL } from 'url';

export interface DeviceStatus {
  connected: boolean;
  status:
    | 'CONNECTED'
    | 'DISCONNECTED'
    | 'SERVICE_NOT_RUNNING'
    | 'DRIVER_NOT_WORKING'
    | 'DEVICE_NOT_DETECTED';
  deviceName: string;
  driverInstalled: boolean;
  serviceRunning: boolean;
  message: string;
  port?: number;
  url?: string;
  details?: unknown;
}

export interface CaptureBridgeResult {
  success: boolean;
  errorCode: number;
  errorDescription: string;
  qualityScore: number;
  templateData: string;
  previewImage?: string;
  rawBmp?: string;
  deviceInfo?: string;
  activeUrl?: string;
}

export class DeviceBridgeService {
  private candidateUrls = [
    'https://localhost:8003/mfs100',
    'http://localhost:8003/mfs100',
    'https://127.0.0.1:8003/mfs100',
    'http://127.0.0.1:8003/mfs100',
    'https://localhost:8004/mfs100',
    'http://localhost:8004/mfs100',
    'http://127.0.0.1:8004',
  ];

  private activeBaseUrl = 'https://localhost:8003/mfs100';
  private port = 8003;

  /**
   * Raw HTTP/HTTPS request with SSL certificate verification disabled
   * to accommodate Mantra MFS100 local self-signed certificates.
   */
  private makeRequest<T>(
    fullUrl: string,
    method: 'GET' | 'POST',
    body?: any,
    timeoutMs: number = 5000
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(fullUrl);
      const isHttps = parsed.protocol === 'https:';
      const transport = isHttps ? https : http;

      const bodyStr = body ? JSON.stringify(body) : null;

      const options: https.RequestOptions = {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method,
        timeout: timeoutMs,
        rejectUnauthorized: false,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
        },
      };

      const req = transport.request(options, (res) => {
        let responseData = '';
        res.setEncoding('utf8');

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const json = JSON.parse(responseData);
            resolve(json as T);
          } catch {
            reject(new Error(`Invalid JSON response: ${responseData.slice(0, 100)}`));
          }
        });
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timed out'));
      });

      req.on('error', (err) => {
        reject(err);
      });

      if (bodyStr) {
        req.write(bodyStr);
      }
      req.end();
    });
  }

  /**
   * Checks Mantra MFS100 Client Service across candidate ports/protocols.
   */
  async checkDeviceStatus(): Promise<DeviceStatus> {
    let lastError = 'Mantra MFS100 service is not responding.';

    for (const url of this.candidateUrls) {
      try {
        // Try info endpoint with POST (standard Mantra client service)
        let data: any = null;
        try {
          data = await this.makeRequest<any>(`${url}/info`, 'POST', {}, 2500);
        } catch {
          data = await this.makeRequest<any>(`${url}/info`, 'GET', undefined, 2500);
        }

        if (data) {
          const parsedUrl = new URL(url);
          this.activeBaseUrl = url;
          this.port = Number(parsedUrl.port) || 8003;

          const errorCode = data.ErrorCode !== undefined ? Number(data.ErrorCode) : 0;

          if (errorCode !== 0) {
            return {
              connected: false,
              status: 'DEVICE_NOT_DETECTED',
              deviceName: data.DeviceInfo?.Model || 'Mantra MFS100',
              driverInstalled: true,
              serviceRunning: true,
              port: this.port,
              url: this.activeBaseUrl,
              message: data.ErrorDescription || `MFS100 returned error code ${errorCode}`,
              details: data,
            };
          }

          return {
            connected: true,
            status: 'CONNECTED',
            deviceName: data.DeviceInfo?.Model || 'Mantra MFS100 Fingerprint Scanner',
            driverInstalled: true,
            serviceRunning: true,
            port: this.port,
            url: this.activeBaseUrl,
            message: 'Mantra MFS100 device connected and ready.',
            details: data,
          };
        }
      } catch (err: any) {
        lastError = err.message || err.code || lastError;
      }
    }

    return {
      connected: false,
      status: 'SERVICE_NOT_RUNNING',
      deviceName: 'Mantra MFS100 Fingerprint Scanner',
      driverInstalled: false,
      serviceRunning: false,
      port: 8003,
      url: 'https://localhost:8003/mfs100',
      message: `Mantra MFS100 Client Service not running at https://localhost:8003/mfs100 (${lastError}). Please start Mantra MFS100 service.`,
    };
  }

  /**
   * Captures real fingerprint from Mantra hardware.
   */
  async captureFingerprint(
    qualityThreshold: number = 60,
    timeoutSeconds: number = 10
  ): Promise<CaptureBridgeResult> {
    const payload = {
      Quality: qualityThreshold,
      TimeOut: timeoutSeconds,
    };

    let lastError = 'MFS100 Client Service not reachable.';

    // Try current active URL first, then all others
    const urlsToTry = [this.activeBaseUrl, ...this.candidateUrls.filter((u) => u !== this.activeBaseUrl)];

    for (const url of urlsToTry) {
      try {
        const data: any = await this.makeRequest(
          `${url}/capture`,
          'POST',
          payload,
          (timeoutSeconds + 4) * 1000
        );

        if (data) {
          this.activeBaseUrl = url;
          const errorCode = Number(data.ErrorCode ?? -1);

          if (errorCode !== 0) {
            return {
              success: false,
              errorCode,
              errorDescription: data.ErrorDescription || `Mantra capture failed with error ${errorCode}`,
              qualityScore: 0,
              templateData: '',
              activeUrl: url,
            };
          }

          const templateData = data.IsoTemplate || data.AnsiTemplate || '';
          const rawBmp = data.BitmapData || '';
          const previewImage = rawBmp
            ? rawBmp.startsWith('data:')
              ? rawBmp
              : `data:image/bmp;base64,${rawBmp}`
            : undefined;

          return {
            success: true,
            errorCode: 0,
            errorDescription: 'Fingerprint captured successfully.',
            qualityScore: Number(data.Quality || 0),
            templateData,
            previewImage,
            rawBmp,
            deviceInfo: 'Mantra MFS100',
            activeUrl: url,
          };
        }
      } catch (err: any) {
        lastError = err.message || err.code || lastError;
      }
    }

    return {
      success: false,
      errorCode: -1,
      errorDescription: `Mantra MFS100 scanner capture failed: ${lastError}. Ensure MFS100 Client Service is running.`,
      qualityScore: 0,
      templateData: '',
      activeUrl: this.activeBaseUrl,
    };
  }
}

export const deviceBridge = new DeviceBridgeService();
