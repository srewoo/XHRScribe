import React from 'react';
import { Box, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { Settings } from '@/types';

export interface SectionProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
}

interface SettingsSectionProps {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export function SettingsSection({ title, description, children }: SettingsSectionProps) {
  return (
    <Box component="section" sx={{ mt: 6, '&:first-of-type': { mt: 4 } }}>
      <Typography variant="h3" component="h2">{title}</Typography>
      {description && <Typography color="text.secondary" sx={{ mt: 0.5, maxWidth: layout.proseWidth }}>{description}</Typography>}
      <Box sx={{ mt: 2 }}>{children}</Box>
    </Box>
  );
}
