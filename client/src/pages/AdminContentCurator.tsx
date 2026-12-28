import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Music,
  ListMusic,
  Disc,
  CheckCircle,
  Clock,
  Play,
  Radio,
} from 'lucide-react';

interface ContentItem {
  id: number;
  type: 'mix' | 'playlist' | 'album';
  title: string;
  submitter: string;
  genre?: string;
  status: 'pending' | 'approved' | 'routed';
  submittedAt: string;
  url?: string;
  routingStatus?: {
    uploaded: boolean;
    rescanned: boolean;
    addedToPlaylist: boolean;
    azuraPlaylistName?: string;
  };
}

export default function AdminContentCurator() {
  // Fetch all content types
  const { data: mixes = [] } = useQuery<ContentItem[]>({
    queryKey: ['/api/mixes', 'approved'],
  });

  const { data: playlists = [] } = useQuery<ContentItem[]>({
    queryKey: ['/api/editor/playlists'],
  });

  const { data: albums = [] } = useQuery<ContentItem[]>({
    queryKey: ['/api/admin/albums/suggestions'],
  });

  const { data: stationPlaylists = [], error: playlistError } = useQuery<{ id: number; name: string }[]>({
    queryKey: ['/api/azuracast/playlists'],
    retry: false,
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-200">
          <Clock className="w-3 h-3 mr-1" /> Pending
        </Badge>;
      case 'approved':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
          <CheckCircle className="w-3 h-3 mr-1" /> Approved
        </Badge>;
      case 'routed':
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
          <Radio className="w-3 h-3 mr-1" /> On Air
        </Badge>;
      default:
        return null;
    }
  };

  const ContentCard = ({ item }: { item: ContentItem }) => (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-lg font-mono">{item.title}</CardTitle>
          {getStatusBadge(item.status)}
        </div>
        <CardDescription className="font-mono">
          by {item.submitter} {item.genre && `• ${item.genre}`}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {item.routingStatus && (
          <div className="text-sm space-y-1 p-3 bg-gray-50 rounded">
            <div className="flex items-center gap-2">
              {item.routingStatus.uploaded ? (
                <CheckCircle className="w-4 h-4 text-green-600" />
              ) : (
                <Clock className="w-4 h-4 text-gray-400" />
              )}
              <span>Uploaded to AzuraCast</span>
            </div>
            <div className="flex items-center gap-2">
              {item.routingStatus.rescanned ? (
                <CheckCircle className="w-4 h-4 text-green-600" />
              ) : (
                <Clock className="w-4 h-4 text-gray-400" />
              )}
              <span>Library Rescanned</span>
            </div>
            <div className="flex items-center gap-2">
              {item.routingStatus.addedToPlaylist ? (
                <CheckCircle className="w-4 h-4 text-green-600" />
              ) : (
                <Clock className="w-4 h-4 text-gray-400" />
              )}
              <span>Added to Playlist</span>
            </div>
            {item.routingStatus.azuraPlaylistName && (
              <div className="text-xs text-gray-600 mt-2">
                → {item.routingStatus.azuraPlaylistName}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          {item.url && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(item.url, '_blank')}
            >
              <Play className="w-4 h-4 mr-1" />
              Preview
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="min-h-screen bg-[#FEFCF9] p-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold font-mono text-navy mb-2">
              COMMUNITY CONTENT CURATOR
            </h1>
            <p className="text-gray-600 font-mono">
              Community submissions, and the playlists on the station
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Content Browser */}
          <div className="lg:col-span-2">
            <Tabs defaultValue="mixes" className="w-full">
              <TabsList className="grid w-full grid-cols-3 font-mono">
                <TabsTrigger value="mixes" className="gap-2">
                  <Music className="w-4 h-4" />
                  Mixes ({mixes.length})
                </TabsTrigger>
                <TabsTrigger value="playlists" className="gap-2">
                  <ListMusic className="w-4 h-4" />
                  Playlists ({playlists.length})
                </TabsTrigger>
                <TabsTrigger value="albums" className="gap-2">
                  <Disc className="w-4 h-4" />
                  Albums ({albums.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="mixes" className="space-y-4 mt-4">
                {mixes.length === 0 ? (
                  <div className="text-center py-12 text-gray-500 font-mono">
                    No mixes submitted yet
                  </div>
                ) : (
                  mixes.map((mix: any) => (
                    <ContentCard
                      key={mix.id}
                      item={{
                        id: mix.id,
                        type: 'mix',
                        title: mix.title,
                        submitter: mix.name,
                        genre: mix.genre,
                        status: mix.status,
                        submittedAt: mix.createdAt,
                        url: mix.url,
                        routingStatus: mix.azuraFilePath ? {
                          uploaded: !!mix.uploadedAt,
                          rescanned: !!mix.rescannedAt,
                          addedToPlaylist: !!mix.playlistLinkedAt,
                          azuraPlaylistName: mix.azuraPlaylistName
                        } : undefined
                      }}
                    />
                  ))
                )}
              </TabsContent>

              <TabsContent value="playlists" className="space-y-4 mt-4">
                {playlists.length === 0 ? (
                  <div className="text-center py-12 text-gray-500 font-mono">
                    No playlists submitted yet
                  </div>
                ) : (
                  playlists.map((playlist: any) => (
                    <ContentCard
                      key={playlist.id}
                      item={{
                        id: playlist.id,
                        type: 'playlist',
                        title: playlist.title,
                        submitter: playlist.curatorName,
                        genre: playlist.genre,
                        status: playlist.status || 'pending',
                        submittedAt: playlist.submittedAt,
                        url: playlist.playlistUrl
                      }}
                    />
                  ))
                )}
              </TabsContent>

              <TabsContent value="albums" className="space-y-4 mt-4">
                {albums.length === 0 ? (
                  <div className="text-center py-12 text-gray-500 font-mono">
                    No albums suggested yet
                  </div>
                ) : (
                  albums.map((album: any) => (
                    <ContentCard
                      key={album.id}
                      item={{
                        id: album.id,
                        type: 'album',
                        title: `${album.title} - ${album.artist}`,
                        submitter: album.suggestedBy,
                        genre: album.genre,
                        status: album.status === 'accepted' ? 'approved' : album.status,
                        submittedAt: album.createdAt,
                        url: album.spotifyUrl
                      }}
                    />
                  ))
                )}
              </TabsContent>
            </Tabs>
          </div>

          <div className="lg:col-span-1">
            <Card className="sticky top-6">
              <CardHeader>
                <CardTitle className="font-mono flex items-center gap-2">
                  <ListMusic className="w-5 h-5" />
                  Station playlists
                </CardTitle>
                <CardDescription>
                  Adding submissions to a playlist from here does not work yet. Schedule recordings from the Radio desk.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {playlistError ? (
                  <p role="alert" className="text-sm text-amber-800">
                    The playlists can't be shown: the station is switched off or not answering.
                  </p>
                ) : stationPlaylists.length === 0 ? (
                  <p className="text-sm text-gray-600">No playlists on the station.</p>
                ) : (
                  <ul className="space-y-1 text-sm text-gray-800">
                    {stationPlaylists.map(playlist => <li key={playlist.id}>{playlist.name}</li>)}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
