import React from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Box, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';

interface DisclosureProps {
  title: string;
  /** Short state shown while collapsed, e.g. "12 requests". */
  detail?: string;
  defaultExpanded?: boolean;
  children: React.ReactNode;
}

export function Disclosure({ title, detail, defaultExpanded, children }: DisclosureProps) {
  return (
    <Accordion defaultExpanded={defaultExpanded} slotProps={{ transition: { unmountOnExit: true }, heading: { component: 'h3' } }}>
      <AccordionSummary expandIcon={<ExpandMore />}>
        <Box component="span" sx={{ display: 'flex', width: '100%', gap: 2, justifyContent: 'space-between', pr: 1 }}>
          <Typography variant="subtitle2" component="span">{title}</Typography>
          {detail && <Typography component="span" color="text.secondary" sx={{ textAlign: 'right' }}>{detail}</Typography>}
        </Box>
      </AccordionSummary>
      <AccordionDetails>{children}</AccordionDetails>
    </Accordion>
  );
}
