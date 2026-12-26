import { stationSettings } from './station/config';
import { openStationSftp, stationJson } from './station/client';

const station = () => stationSettings().shortName ?? stationSettings().stationId;

export async function rescanLibrary() {
  try {
    // Use admin endpoint (more reliable than station endpoint)
    await stationJson(`/api/admin/station/${station()}/files/rescan`, 'POST', {});
    console.log('✅ AzuraCast library rescan completed');
  } catch (error: any) {
    console.warn('⚠️ AzuraCast library rescan failed:', error.message);
    // Don't throw - treat as non-critical for workflow
  }
}

export async function ensurePlaylist(name: string) {
  const playlists = await stationJson<any[]>(`/api/station/${station()}/playlists`);
  
  const found = playlists.find((p: any) => p.name === name);
  if (found) return found;

  return stationJson(`/api/station/${station()}/playlists`, 'POST', {
    name, 
    type: "default", 
    order: "shuffle", 
    is_enabled: true,
    include_in_on_demand: true
  });
}

export async function addMediaToPlaylist(playlistId: number, paths: string[]) {
  return stationJson(`/api/station/${station()}/playlist/${playlistId}/media`, 'POST', { paths });
}

export async function createSchedule(
  playlistId: number, 
  days: string[], 
  startTime: string, 
  endTime: string, 
  loopOnce = true
) {
  return stationJson(`/api/station/${station()}/playlist/${playlistId}/schedule`, 'POST', {
    days, 
    start_time: startTime, 
    end_time: endTime, 
    loop_once: loopOnce 
  });
}

export async function uploadViaSftp(localPath: string, remoteFilename: string) {
  const sftp = await openStationSftp();
  
  // Upload to station media folder
  await sftp.put(localPath, remoteFilename);
  await sftp.end();
  
  return remoteFilename;
}

export async function getNowPlaying() {
  return stationJson(`/api/nowplaying/${station()}`);
}
