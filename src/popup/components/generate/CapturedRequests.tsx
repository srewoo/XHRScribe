import React, { useState } from 'react';
import { Box, Button } from '@mui/material';
import { AskConfirm } from '@/components/ui/useConfirm';
import { useStore } from '@/store/useStore';
import { RecordingSession } from '@/types';
import { plural } from '@/utils/format';
import RequestList from '../RequestList';

export default function CapturedRequests({ session, askConfirm }: { session: RecordingSession; askConfirm: AskConfirm }) {
  const { deleteRequests } = useStore();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const handleDelete = async () => {
    const confirmed = await askConfirm({
      title: `Delete ${plural(selected.size, 'request')}?`,
      message: "They will be removed from this session. This can't be undone.",
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) return;
    await deleteRequests(session.id, [...selected]);
    stopSelecting();
  };

  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        {selecting ? (
          <>
            <Button variant="outlined" color="error" disabled={selected.size === 0} onClick={handleDelete}>
              Delete {plural(selected.size, 'request')}
            </Button>
            <Button onClick={() => setSelected(new Set(session.requests.map(({ id }) => id)))}>Select all</Button>
            <Button onClick={stopSelecting}>Cancel</Button>
          </>
        ) : (
          <Button variant="outlined" onClick={() => setSelecting(true)} disabled={session.requests.length === 0}>Select to delete</Button>
        )}
      </Box>
      <RequestList requests={session.requests} selectionMode={selecting} selectedIds={selected} onToggleSelect={toggle} />
    </>
  );
}
