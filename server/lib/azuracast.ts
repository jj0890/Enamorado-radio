import { stationSettings } from '../station/config';
import { openStationSftp, stationFetch } from '../station/client';

export async function pushToAzuraCast(localFilePath: string, fileName: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { shortName, refusal } = stationSettings();
    if (refusal) throw new Error(refusal);
    if (!shortName) throw new Error('Missing AzuraCast configuration');

    // Upload via SFTP
    const remotePath = `/var/azuracast/stations/${shortName}/media/${fileName}`;
    const sftp = await openStationSftp();
    
    await sftp.fastPut(localFilePath, remotePath);
    await sftp.end();

    // Trigger library rescan
    const rescanResponse = await stationFetch(`/api/station/${shortName}/files/rescan`, { method: 'POST' });

    if (!rescanResponse.ok) {
      console.warn('AzuraCast rescan failed:', rescanResponse.status, rescanResponse.statusText);
    }

    return { success: true };
  } catch (error) {
    console.error('AzuraCast push failed:', error);
    return { success: false, error: String(error) };
  }
}
