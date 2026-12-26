import { useQuery } from '@tanstack/react-query';
import { useRoute } from 'wouter';
import { EpisodePlayer } from '@/components/EpisodePlayer';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import type { Episode } from '@shared/schema-clean';

export default function EpisodeView() {
  const [, params] = useRoute('/episode/:id');
  const episodeId = params?.id ? parseInt(params.id) : null;

  const { data: episode, isLoading, error } = useQuery<Episode | null>({
    queryKey: ['/api/episodes', episodeId],
    queryFn: async () => {
      if (!episodeId) throw new Error('Episode ID is required');
      const response = await fetch(`/api/episodes/${episodeId}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Failed to fetch episode');
      return response.json();
    },
    enabled: !!episodeId,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black text-white">
        <LoadingSpinner />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black text-white">
        <div className="text-center px-4" role="alert">
          <h1 className="text-2xl font-bold mb-4">This episode could not be loaded</h1>
          <p className="text-gray-400 mb-4">Check your connection and try again.</p>
          <button className="underline" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div>
    );
  }

  if (!episode) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black text-white">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Episode Not Found</h1>
          <p className="text-gray-400">The episode you're looking for doesn't exist.</p>
        </div>
      </div>
    );
  }

  return <EpisodePlayer episode={episode} />;
}