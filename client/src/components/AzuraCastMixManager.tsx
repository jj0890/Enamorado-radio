import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Upload, CheckCircle, AlertCircle } from 'lucide-react';

export default function AzuraCastMixManager() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customFilename, setCustomFilename] = useState('');

  // Upload mutation
  const uploadMutation = useMutation({
    mutationFn: async (data: FormData) => {
      const response = await fetch('/api/mix/upload', {
        method: 'POST',
        body: data
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Upload failed');
      }
      
      return response.json();
    }
  });

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      // Auto-generate filename
      const baseName = file.name.replace(/\.[^/.]+$/, "");
      setCustomFilename(baseName.replace(/\s+/g, '_'));
    }
  };

  const handleUpload = () => {
    if (!selectedFile) return;

    const formData = new FormData();
    formData.append('file', selectedFile);
    if (customFilename) {
      formData.append('final_filename', customFilename + '.mp3');
    }

    uploadMutation.mutate(formData);
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6">
      <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        This uploads a file to the station's library. It does not add it to a playlist or schedule it:
        use the Radio desk for that.
      </p>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-navy" />
            Upload Mix to AzuraCast
          </CardTitle>
          <CardDescription>
            Upload audio file directly to AzuraCast media library
          </CardDescription>
        </CardHeader>
        
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mixFile">Audio File</Label>
            <Input
              id="mixFile"
              type="file"
              accept="audio/*,.mp3,.wav,.flac"
              onChange={handleFileSelect}
              disabled={uploadMutation.isPending}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="filename">Custom Filename</Label>
            <Input
              id="filename"
              value={customFilename}
              onChange={(e) => setCustomFilename(e.target.value)}
              placeholder="artist_track_name"
              disabled={uploadMutation.isPending}
            />
          </div>

          <Button 
            onClick={handleUpload}
            disabled={!selectedFile || uploadMutation.isPending}
            className="w-full"
          >
            {uploadMutation.isPending ? 'Uploading...' : 'Upload to AzuraCast'}
          </Button>

          {uploadMutation.isSuccess && (
            <div role="status" className="text-sm text-green-800">
              <CheckCircle className="w-4 h-4 inline mr-2" />
              {uploadMutation.data?.filename} is in the station's library.
            </div>
          )}

          {uploadMutation.isError && (
            <div className="text-red-600 text-sm">
              <AlertCircle className="w-4 h-4 inline mr-2" />
              {uploadMutation.error?.message}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
