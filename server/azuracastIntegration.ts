import { stationSettings } from './station/config';
import { openStationSftp, stationFetch } from './station/client';
import path from 'path';
import fs from 'fs';

// Clean community mixes folder structure
const COMMUNITY_DIR = '/var/azuracast/stations/enamorado_radio/media/Community Mixes';

function buildAzuraFilename(artist: string, title: string, d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const safe = (s: string) => s.replace(/[\/\\:*?"<>|]/g, '').trim();
  
  // Remove existing .mp3 extension from title to prevent double extensions
  const cleanTitle = (title || 'Untitled').replace(/\.mp3$/i, '');
  
  return `${safe(artist || 'Unknown')} — ${safe(cleanTitle)} (${y}-${m}-${day}).mp3`;
}

export class AzuraCastIntegration {
  // Upload file to AzuraCast via SFTP to Community Mixes folder
  async uploadFile(localPath: string, fileName: string): Promise<string> {
    if (!fs.existsSync(localPath)) {
      throw new Error(`Local file not found: ${localPath}`);
    }

    const targetDir = COMMUNITY_DIR;
    const remotePath = `${targetDir}/${fileName}`;

    const sftp = await openStationSftp();
    
    try {

      // Create target directory if it doesn't exist
      try {
        await sftp.mkdir(targetDir, true);
      } catch (err) {
        // Directory might already exist
      }

      // Upload file
      await sftp.fastPut(localPath, remotePath);
      console.log(`✅ Uploaded ${fileName} to AzuraCast: ${remotePath}`);
      
      return remotePath;
    } finally {
      await sftp.end();
    }
  }

  // Trigger AzuraCast library rescan
  async rescanLibrary(): Promise<boolean> {
    try {
      const { shortName, stationId } = stationSettings();
      const response = await stationFetch(`/api/station/${shortName ?? stationId}/files/rescan`, { method: 'POST' });

      if (!response.ok) {
        throw new Error(`Rescan failed: ${response.status} ${response.statusText}`);
      }

      console.log('✅ AzuraCast library rescan triggered');
      return true;
    } catch (error) {
      console.error('❌ AzuraCast rescan failed:', error);
      return false;
    }
  }

  // Full workflow: upload file and rescan
  // New method with clean filename generation
  async pushFileToAzuraCast(localPath: string, artist: string, title: string): Promise<{ 
    success: boolean; 
    remotePath?: string; 
    fileName?: string;
    error?: string 
  }> {
    try {
      const fileName = buildAzuraFilename(artist, title);
      const remotePath = await this.uploadFile(localPath, fileName);
      const rescanSuccess = await this.rescanLibrary();
      
      if (!rescanSuccess) {
        console.warn('⚠️ File uploaded but rescan failed - file may not appear in AzuraCast immediately');
      }

      return {
        success: true,
        remotePath,
        fileName,
      };
    } catch (error) {
      console.error('❌ AzuraCast push failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  // Legacy method for backwards compatibility
  async pushFileToAzuraCastLegacy(localPath: string, fileName: string): Promise<{ 
    success: boolean; 
    remotePath?: string; 
    error?: string 
  }> {
    try {
      const remotePath = await this.uploadFile(localPath, fileName);
      const rescanSuccess = await this.rescanLibrary();
      
      if (!rescanSuccess) {
        console.warn('⚠️ File uploaded but rescan failed - file may not appear in AzuraCast immediately');
      }

      return {
        success: true,
        remotePath,
      };
    } catch (error) {
      console.error('❌ AzuraCast push failed:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}

export const azuracastIntegration = new AzuraCastIntegration();