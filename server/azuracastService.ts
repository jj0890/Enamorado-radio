import type Client from 'ssh2-sftp-client';
import { stationSettings } from './station/config';
import { openStationSftp, stationFetch, stationJson } from './station/client';
import path from 'path';
import { IStorage } from './storage';

export interface CreateStreamerRequest {
  streamer_username: string;
  streamer_password: string;
  display_name: string;
  comments?: string;
  is_active?: boolean;
}

export interface StreamerResponse {
  id: number;
  streamer_username: string;
  display_name: string;
  is_active: boolean;
}

export class AzuraCastService {
  private managesStreamers = false;

  async testConnection() {
    try {
      // Test API connection
      const response = await stationFetch('/api/nowplaying');
      
      if (!response.ok) {
        throw new Error(`API returned ${response.status}`);
      }

      const data = await response.json();
      
      // Test SFTP connection
      const sftp = await openStationSftp();
      await sftp.end();

      const { streamUrl, baseUrl, shortName } = stationSettings();
      return {
        success: true,
        streamUrl,
        publicPlayerUrl: shortName ? `${baseUrl}/public/${shortName}` : null,
        apiResponse: data
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  async getNowPlaying() {
    try {
      const response = await stationFetch('/api/nowplaying');

      if (!response.ok) {
        throw new Error(`API returned ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error('AzuraCast nowplaying error:', error);
      return null;
    }
  }

  async uploadMixToAzuraCast(mixTitle: string, artistName: string, tempFilePath: string) {
    let sftp: Client | null = null;
    
    try {
      sftp = await openStationSftp();

      // Create target filename
      const safeTitle = mixTitle.replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_');
      const safeArtist = artistName.replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_');
      const filename = `${safeArtist}-${safeTitle}.mp3`;
      
      // Try different media paths
      const possiblePaths = [
        '/var/azuracast/stations/enamorado_radio/media/',
        '/home/azuracast/stations/enamorado_radio/media/',
        '/media/',
        '/uploads/'
      ];

      let uploadPath = '';
      for (const testPath of possiblePaths) {
        try {
          const files = await sftp.list(testPath);
          uploadPath = testPath;
          console.log(`✅ Found accessible path: ${uploadPath}`);
          break;
        } catch (e) {
          console.log(`❌ Path not accessible: ${testPath}`);
        }
      }

      if (!uploadPath) {
        // Default to user home directory
        uploadPath = './';
        console.log('Using home directory for upload');
      }

      const targetPath = path.posix.join(uploadPath, filename);
      await sftp.put(tempFilePath, targetPath);
      
      console.log(`✅ Uploaded ${filename} to AzuraCast at ${targetPath}`);
      
      await sftp.end();
      return { success: true, path: targetPath, filename };
    } catch (error) {
      await sftp?.end().catch(() => {});
      throw error;
    }
  }

  /**
   * Streamer accounts need a station that may be changed. Station settings come from the
   * environment only: an address or key saved in the database is ignored, so a copy of the
   * database cannot point another server at the live station.
   */
  async initializeWithStorage(_storage?: IStorage): Promise<boolean> {
    this.managesStreamers = !stationSettings().refusal;
    return this.managesStreamers;
  }

  /**
   * Check if streamer management is configured
   */
  isStreamerManagementConfigured(): boolean {
    return this.managesStreamers && !stationSettings().refusal;
  }

  private streamers(suffix = '') {
    if (!this.isStreamerManagementConfigured()) {
      throw new Error(stationSettings().refusal ?? 'AzuraCast streamer management not configured');
    }
    return `/api/station/${stationSettings().stationId}/streamers${suffix}`;
  }

  /** Create a streamer account in AzuraCast */
  async createStreamer(data: CreateStreamerRequest): Promise<StreamerResponse> {
    const made = await stationJson<StreamerResponse>(this.streamers(), 'POST', data);
    console.log(`✅ Created AzuraCast streamer: ${data.streamer_username} (ID: ${made.id})`);
    return made;
  }

  /** Update a streamer account in AzuraCast */
  async updateStreamer(streamerId: number, data: Partial<CreateStreamerRequest>): Promise<StreamerResponse> {
    return stationJson<StreamerResponse>(this.streamers(`/${streamerId}`), 'PUT', data);
  }

  /** Delete a streamer account in AzuraCast */
  async deleteStreamer(streamerId: number): Promise<void> {
    await stationJson(this.streamers(`/${streamerId}`), 'DELETE');
    console.log(`✅ Deleted AzuraCast streamer: ${streamerId}`);
  }
}

export const azuracastService = new AzuraCastService();