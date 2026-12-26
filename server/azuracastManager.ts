import type Client from 'ssh2-sftp-client';
import { stationSettings } from './station/config';
import { openStationSftp, stationFetch } from './station/client';
import { storage } from './storage';

/**
 * AzuraCast Manager - Complete upload & scheduling workflow
 * Handles SFTP uploads, library rescans, and playlist management
 */
export class AzuraCastManager {
  /**
   * Complete upload workflow: SFTP → Rescan → Database Update
   */
  async uploadEpisode(episodeId: number, filePath: string, metadata: {
    title: string;
    showSlug: string;
    artist?: string;
    album?: string;
    fileName?: string; // a fixed name makes a retried upload overwrite instead of duplicating
  }): Promise<{ 
    success: boolean; 
    azuraFilePath?: string; 
    mediaPath?: string; // the same file as AzuraCast's library names it
    error?: string;
    errorType?: 'sftp_connection' | 'sftp_auth' | 'sftp_upload' | 'rescan' | 'network' | 'unknown';
    stage?: 'connecting' | 'uploading' | 'rescanning' | 'completed';
  }> {
    let sftp: Client | null = null;
    let currentStage: 'connecting' | 'uploading' | 'rescanning' | 'completed' = 'connecting';

    try {
      console.log(`🚀 Starting upload for episode ${episodeId}`);
      
      // Generate AzuraCast file path - use station SLUG for SFTP paths, not numeric ID
      const { shortName, refusal, sftp: door } = stationSettings();
      if (refusal) throw new Error(refusal);
      if (!shortName) throw new Error('Uploads are not configured: set AZURACAST_STATION_SLUG.');
      const fileName = metadata.fileName ?? `${metadata.showSlug}-${Date.now()}.mp3`;
      const remotePath = `/var/azuracast/stations/${shortName}/media/Shows/${metadata.showSlug}/${fileName}`;
      
      // SFTP Upload - Connection Stage
      console.log(`📤 Connecting to the station's SFTP server...`);
      currentStage = 'connecting';
      
      try {
        sftp = await openStationSftp();
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Unknown error';
        
        // Determine specific error type
        if (errorMsg.includes('ECONNREFUSED') || errorMsg.includes('ETIMEDOUT') || errorMsg.includes('EHOSTUNREACH')) {
          throw new Error(`Connection failed: Could not reach SFTP server at ${door?.host}:${door?.port}. Please verify the server is running and accessible.`);
        } else if (errorMsg.includes('authentication') || errorMsg.includes('password') || errorMsg.includes('denied')) {
          throw new Error(`Authentication failed: Invalid SFTP credentials. Please check username and password in settings.`);
        } else {
          throw new Error(`SFTP connection error: ${errorMsg}`);
        }
      }
      
      console.log(`✅ Connected to SFTP server`);
      
      // Create directory if needed
      const remoteDir = `/var/azuracast/stations/${shortName}/media/Shows/${metadata.showSlug}`;
      try {
        await sftp.mkdir(remoteDir, true);
      } catch (error) {
        console.warn(`⚠️ Could not create directory (may already exist): ${remoteDir}`);
      }
      
      // Upload Stage
      console.log(`📤 Uploading to: ${remotePath}`);
      currentStage = 'uploading';
      
      await sftp.put(filePath, remotePath);
      await sftp.end();
      
      console.log(`✅ SFTP upload completed`);
      
      // Rescan Stage
      console.log(`🔄 Triggering library rescan...`);
      currentStage = 'rescanning';
      
      const rescanResult = await this.triggerRescan();
      
      if (rescanResult.success) {
        console.log(`✅ Library rescan completed`);
      } else {
        console.warn(`⚠️ Rescan may have failed:`, rescanResult.error);
        // Don't fail the whole upload if rescan fails - file is already there
      }
      
      currentStage = 'completed';
      console.log(`✅ Episode ${episodeId} upload workflow completed`);
      
      return {
        success: true,
        azuraFilePath: remotePath,
        mediaPath: `Shows/${metadata.showSlug}/${fileName}`,
        stage: 'completed'
      };
      
    } catch (error) {
      console.error(`❌ Upload failed for episode ${episodeId} at stage: ${currentStage}`, error);
      
      try {
        await sftp?.end();
      } catch (e) {
        // Ignore SFTP cleanup errors
      }
      
      const errorMsg = error instanceof Error ? error.message : 'Unknown upload error';
      
      // Determine error type
      let errorType: 'sftp_connection' | 'sftp_auth' | 'sftp_upload' | 'rescan' | 'network' | 'unknown' = 'unknown';
      
      if (currentStage === 'connecting') {
        if (errorMsg.includes('Authentication') || errorMsg.includes('denied') || errorMsg.includes('credentials')) {
          errorType = 'sftp_auth';
        } else if (errorMsg.includes('Connection') || errorMsg.includes('ECONNREFUSED') || errorMsg.includes('ETIMEDOUT')) {
          errorType = 'sftp_connection';
        } else {
          errorType = 'network';
        }
      } else if (currentStage === 'uploading') {
        errorType = 'sftp_upload';
      } else if (currentStage === 'rescanning') {
        errorType = 'rescan';
      }
      
      return {
        success: false,
        error: errorMsg,
        errorType,
        stage: currentStage
      };
    }
  }

  /**
   * Trigger AzuraCast library rescan
   */
  async triggerRescan(): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await stationFetch(`/api/admin/station/${stationSettings().stationId}/files/rescan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      
      if (!response.ok) {
        return {
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`
        };
      }
      
      return { success: true };
      
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown rescan error'
      };
    }
  }

  /**
   * Create or get playlist for a show
   */
  async ensurePlaylist(showSlug: string, showTitle: string, exactName = false): Promise<{ playlistId?: string; error?: string }> {
    try {
      // First, try to get existing playlists
      const response = await stationFetch(`/api/station/${stationSettings().stationId}/playlists`);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const playlists = await response.json();
      
      // Look for existing playlist
      const existingPlaylist = playlists.find((p: any) => 
        p.name === showTitle || p.name === `${showTitle} Reruns`
      );
      
      if (existingPlaylist) {
        console.log(`✅ Found existing playlist: ${existingPlaylist.name}`);
        return { playlistId: existingPlaylist.id.toString() };
      }
      
      // Create new playlist
      const createResponse = await stationFetch(`/api/station/${stationSettings().stationId}/playlists`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: exactName ? showTitle : `${showTitle} Reruns`,
          description: `Reruns and episodes from ${showTitle}`,
          is_enabled: true,
          type: 'standard'
        })
      });
      
      if (!createResponse.ok) {
        throw new Error(`Failed to create playlist: HTTP ${createResponse.status}`);
      }
      
      const newPlaylist = await createResponse.json();
      console.log(`✅ Created new playlist: ${newPlaylist.name}`);
      
      return { playlistId: newPlaylist.id.toString() };
      
    } catch (error) {
      console.error(`❌ Playlist management failed:`, error);
      return {
        error: error instanceof Error ? error.message : 'Unknown playlist error'
      };
    }
  }

  /**
   * Add an uploaded file to a playlist. AzuraCast names files relative to the station's
   * media folder and imports uploads on its own schedule, so "not there yet" can be retried.
   */
  async addToPlaylist(playlistId: string, filePath: string): Promise<{ success: boolean; error?: string }> {
    try {
      const mediaPath = filePath.replace(/^.*\/media\//, '');
      const listed = await this.api('GET', 'files');
      if (!(await listed.json()).some((f: any) => f.path === mediaPath)) {
        return { success: false, error: "AzuraCast hasn't imported the file yet. Try again in a few minutes." };
      }
      await this.api('PUT', 'files/batch', { do: 'playlist', files: [mediaPath], dirs: [], playlists: [Number(playlistId)] });
      return { success: true };
    } catch (error) {
      console.error(`❌ Failed to add to playlist:`, error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown playlist add error' };
    }
  }

  /**
   * Set when a playlist plays, in the station's own time zone. Replaces the playlist's
   * schedule, so sending the same time twice leaves one entry.
   */
  async scheduleEpisode(playlistId: string, startTime: Date, duration: number = 3600): Promise<{ success: boolean; error?: string }> {
    try {
      const at = (date: Date) => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
          timeZone: stationSettings().timeZone,
          year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(date).map(p => [p.type, p.value]));
        return { date: `${parts.year}-${parts.month}-${parts.day}`, time: Number(parts.hour) * 100 + Number(parts.minute) };
      };
      const start = at(startTime);
      const end = at(new Date(startTime.getTime() + duration * 1000));
      await this.api('PUT', `playlist/${playlistId}`, {
        schedule_items: [{ start_time: start.time, end_time: end.time, start_date: start.date, end_date: end.date, days: [], loop_once: true }],
      });
      return { success: true };
    } catch (error) {
      console.error(`❌ Scheduling failed:`, error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown scheduling error' };
    }
  }

  private async api(method: string, route: string, body?: unknown) {
    const response = await stationFetch(`/api/station/${stationSettings().stationId}/${route}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`AzuraCast answered ${response.status} to ${method} ${route}`);
    return response;
  }

  /**
   * Get current file path mapping for now playing lookups
   */
  async getFilePathMapping(): Promise<{ [filePath: string]: number }> {
    try {
      // Note: File path mapping for now playing lookups
      // Currently not actively used - placeholder for future functionality
      return {};
    } catch (error) {
      console.error('Failed to get file path mapping:', error);
      return {};
    }
  }
}

export const azuraCastManager = new AzuraCastManager();