import React, { useState } from 'react';
import { Box, IconButton, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import Settings from '@mui/icons-material/SettingsOutlined';
import Help from '@mui/icons-material/HelpOutline';
import Close from '@mui/icons-material/Close';
import Minimize from '@mui/icons-material/Remove';
import OpenInFull from '@mui/icons-material/OpenInFull';
import CloseFullscreen from '@mui/icons-material/CloseFullscreen';
import { sendPanelMessage } from '../hooks/useRecording';

function HeaderButton({ label, onClick, children }: { label: string; onClick: (e: React.MouseEvent<HTMLElement>) => void; children: React.ReactNode }) {
  return (
    <Tooltip title={label}>
      <IconButton aria-label={label} onClick={onClick}>{children}</IconButton>
    </Tooltip>
  );
}

export default function PanelHeader() {
  const [expanded, setExpanded] = useState(false);
  const [helpAnchor, setHelpAnchor] = useState<HTMLElement | null>(null);

  const openPage = (path: string) => {
    window.open(chrome.runtime.getURL(path), '_blank');
    setHelpAnchor(null);
  };
  const toggleSize = () => {
    setExpanded((value) => !value);
    sendPanelMessage('XHRSCRIBE_MAXIMIZE');
  };

  return (
    <Box component="header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: { xs: 2, sm: 3 }, pr: 1, py: 1 }}>
      <Typography variant="h4" component="h1" sx={{ flex: 1, minWidth: 0 }}>XHRScribe</Typography>
      <HeaderButton label="Help" onClick={(e) => setHelpAnchor(e.currentTarget)}><Help fontSize="small" /></HeaderButton>
      <HeaderButton label="Settings" onClick={() => chrome.runtime.openOptionsPage()}><Settings fontSize="small" /></HeaderButton>
      <HeaderButton label={expanded ? 'Restore width' : 'Widen panel'} onClick={toggleSize}>
        {expanded ? <CloseFullscreen fontSize="small" /> : <OpenInFull fontSize="small" />}
      </HeaderButton>
      <HeaderButton label="Minimise" onClick={() => sendPanelMessage('XHRSCRIBE_MINIMIZE')}><Minimize fontSize="small" /></HeaderButton>
      <HeaderButton label="Close" onClick={() => sendPanelMessage('XHRSCRIBE_CLOSE')}><Close fontSize="small" /></HeaderButton>

      <Menu anchorEl={helpAnchor} open={Boolean(helpAnchor)} onClose={() => setHelpAnchor(null)}>
        <MenuItem onClick={() => openPage('help.html')}>User guide</MenuItem>
        <MenuItem onClick={() => openPage('privacy-policy.html')}>Privacy policy</MenuItem>
        <MenuItem disabled>
          <ListItemText primary={`Version ${chrome.runtime.getManifest().version}`} />
        </MenuItem>
      </Menu>
    </Box>
  );
}
