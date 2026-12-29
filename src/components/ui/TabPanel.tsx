import React, { useRef } from 'react';
import { Box } from '@mui/material';

interface TabPanelProps {
  /** Keep state (form input, results) once the tab has been opened. */
  keepMounted?: boolean;
  idPrefix: string;
  index: number;
  value: number;
  children: React.ReactNode;
}

export function TabPanel({ idPrefix, index, value, keepMounted, children }: TabPanelProps) {
  const active = value === index;
  const visited = useRef(false);
  if (active) visited.current = true;
  return (
    <Box
      role="tabpanel"
      hidden={!active}
      id={`${idPrefix}-tabpanel-${index}`}
      aria-labelledby={`${idPrefix}-tab-${index}`}
    >
      {(active || (keepMounted && visited.current)) && children}
    </Box>
  );
}

/** ARIA wiring for a tab button so screen readers link it to its panel. */
export function tabProps(idPrefix: string, index: number) {
  return { id: `${idPrefix}-tab-${index}`, 'aria-controls': `${idPrefix}-tabpanel-${index}` };
}
