import React, { useState } from 'react';
import { Box, Button, ButtonBase, IconButton, Menu, MenuItem, Skeleton, Typography } from '@mui/material';
import MoreVert from '@mui/icons-material/MoreVert';
import { EmptyState } from '@/components/ui/EmptyState';
import { useConfirm } from '@/components/ui/useConfirm';
import { useStore } from '@/store/useStore';
import { RecordingSession } from '@/types';
import { formatDateTime, hostOf, plural } from '@/utils/format';
import { exportBundle, exportHar } from '../sessionExport';
import { sessionSource } from '../sessionLabels';
import RenameDialog from './RenameDialog';

const SESSIONS_PER_PAGE = 10;
const SKELETON_ROWS = 4;

interface SessionListProps {
  sessions: RecordingSession[];
  loading?: boolean;
  onOpen: (session: RecordingSession) => void;
  emptyActions?: React.ReactNode;
}

function SessionRow({ session, onOpen, onMenu }: {
  session: RecordingSession;
  onOpen: () => void;
  onMenu: (anchor: HTMLElement) => void;
}) {
  const details = [
    sessionSource(session),
    plural(session.requests.length, 'request'),
    session.startTime ? formatDateTime(session.startTime) : undefined,
    hostOf(session.url),
  ].filter(Boolean).join(', ');
  return (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1, borderBottom: 1, borderColor: 'divider' }}>
      <ButtonBase
        onClick={onOpen}
        title={session.name}
        sx={{ flex: 1, minWidth: 0, display: 'block', textAlign: 'left', py: 1.5, px: 1, mx: -1, borderRadius: 1, '&:hover': { bgcolor: 'action.hover' } }}
      >
        <Typography variant="subtitle2" component="span" noWrap sx={{ display: 'block' }}>{session.name}</Typography>
        <Typography component="span" color="text.secondary" noWrap sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>{details}</Typography>
      </ButtonBase>
      <IconButton aria-label={`More actions for ${session.name}`} aria-haspopup="menu" onClick={(e) => onMenu(e.currentTarget)}>
        <MoreVert />
      </IconButton>
    </Box>
  );
}

function LoadingRows() {
  return (
    <Box aria-busy="true" aria-label="Loading sessions" sx={{ pt: 3 }}>
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <Box key={i} sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
          <Typography variant="subtitle2"><Skeleton width="50%" /></Typography>
          <Typography><Skeleton width="75%" /></Typography>
        </Box>
      ))}
    </Box>
  );
}

export default function SessionList({ sessions, loading = false, onOpen, emptyActions }: SessionListProps) {
  const { deleteSession, renameSession } = useStore();
  const { askConfirm, confirmDialog } = useConfirm();
  const [menu, setMenu] = useState<{ anchor: HTMLElement; session: RecordingSession } | null>(null);
  const [renaming, setRenaming] = useState<RecordingSession | null>(null);
  const [visibleCount, setVisibleCount] = useState(SESSIONS_PER_PAGE);

  const run = (action: (session: RecordingSession) => void) => () => {
    if (menu) action(menu.session);
    setMenu(null);
  };
  const confirmDelete = async (session: RecordingSession) => {
    const confirmed = await askConfirm({
      title: 'Delete session?',
      message: `"${session.name}" and its ${plural(session.requests.length, 'request')} will be removed. This can't be undone.`,
      confirmLabel: 'Delete session',
      destructive: true,
    });
    if (confirmed) await deleteSession(session.id);
  };

  if (sessions.length === 0) {
    if (loading) return <LoadingRows />;
    return (
      <EmptyState
        title="No sessions yet"
        description="A session is a set of captured API requests. Record one from this tab, or import a HAR, Postman, OpenAPI or Insomnia file."
        actions={emptyActions}
      />
    );
  }

  const remaining = sessions.length - visibleCount;
  return (
    <Box sx={{ pt: 3, pb: 4 }}>
      <Typography variant="h2">{plural(sessions.length, 'session')}</Typography>
      <Typography color="text.secondary">Open one to generate tests from it.</Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 2 }}>
        {sessions.slice(0, visibleCount).map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            onOpen={() => onOpen(session)}
            onMenu={(anchor) => setMenu({ anchor, session })}
          />
        ))}
      </Box>
      {remaining > 0 && (
        <Button sx={{ mt: 1, ml: -1.5 }} onClick={() => setVisibleCount((n) => n + SESSIONS_PER_PAGE)}>
          Show {Math.min(remaining, SESSIONS_PER_PAGE)} more of {remaining}
        </Button>
      )}

      <Menu anchorEl={menu?.anchor} open={menu !== null} onClose={() => setMenu(null)}>
        <MenuItem onClick={run(setRenaming)}>Rename</MenuItem>
        <MenuItem onClick={run(exportHar)}>Export as HAR</MenuItem>
        <MenuItem onClick={run(exportBundle)}>Export to share (.xhrscribe)</MenuItem>
        <MenuItem onClick={run(confirmDelete)} sx={{ color: 'error.main' }}>Delete</MenuItem>
      </Menu>
      {renaming && (
        <RenameDialog
          initialName={renaming.name}
          onClose={() => setRenaming(null)}
          onRename={(name) => renameSession(renaming.id, name)}
        />
      )}
      {confirmDialog}
    </Box>
  );
}
