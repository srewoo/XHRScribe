import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { downloadText } from '@/utils/download';
import { sampleHAR, samplePostman } from '../utils/importSamples';

interface FormatInfo {
  name: string;
  hint: string;
  sample?: { fileName: string; content: unknown };
}

const FORMATS: FormatInfo[] = [
  { name: 'HAR (.har)', hint: 'Network tab of browser DevTools, or a proxy such as Charles', sample: { fileName: 'sample.har', content: sampleHAR } },
  { name: 'Postman collection (.json)', hint: 'Collection v2 or v2.1 export', sample: { fileName: 'sample.postman_collection.json', content: samplePostman } },
  { name: 'OpenAPI or Swagger (.json)', hint: 'Convert YAML specs to JSON first' },
  { name: 'Insomnia export (.json)', hint: 'Exported as Insomnia v4' },
  { name: 'Shared session (.xhrscribe)', hint: 'Exported from the Sessions tab by someone else' },
];

export default function ImportFormats() {
  return (
    <Box component="section" sx={{ mt: 6 }}>
      <Typography variant="h4" component="h3">Supported files</Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 1 }}>
        {FORMATS.map(({ name, hint, sample }) => (
          <Box component="li" key={name} sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2" component="p">{name}</Typography>
              <Typography color="text.secondary">{hint}</Typography>
            </Box>
            {sample && (
              <Button
                aria-label={`Download sample ${name}`}
                onClick={() => downloadText(JSON.stringify(sample.content, null, 2), sample.fileName, 'application/json')}
              >
                Get a sample
              </Button>
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
