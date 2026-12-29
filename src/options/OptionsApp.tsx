import React, { useState } from 'react';
import { Alert, Box, Button, Link, Skeleton, Tab, Tabs, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import { layout, target } from '@/designTokens';
import { TabPanel, tabProps } from '@/components/ui/TabPanel';
import { useConfirm } from '@/components/ui/useConfirm';
import AdvancedSection from './sections/AdvancedSection';
import AiSection from './sections/AiSection';
import FilterSection from './sections/FilterSection';
import PrivacySection from './sections/PrivacySection';
import { Notice, useSettingsDraft } from './useSettingsDraft';

const TAB_LABELS = ['AI', 'Privacy', 'Filtering', 'Advanced'];
const ID_PREFIX = 'xhrscribe-options';
const SKELETON_FIELDS = 3;

const column = { width: '100%', maxWidth: layout.settingsWidth, mx: 'auto', px: { xs: 2, sm: 3 } };

function LoadingFields() {
  return (
    <Box aria-busy="true" aria-label="Loading settings" sx={{ mt: 4 }}>
      <Typography variant="h3"><Skeleton width="25%" /></Typography>
      {Array.from({ length: SKELETON_FIELDS }, (_, i) => <Skeleton key={i} variant="rounded" sx={{ mt: 3, height: target.primary }} />)}
    </Box>
  );
}

function SaveBar({ dirty, saving, notice, onSave, onDiscard }: {
  dirty: boolean; saving: boolean; notice: Notice | null; onSave: () => void; onDiscard: () => void;
}) {
  const saved = notice?.severity === 'success' && !dirty;
  return (
    <Box sx={{ position: 'sticky', bottom: 0, zIndex: 1, bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider' }}>
      <Box sx={{ ...column, py: 1.5 }}>
        {notice?.severity === 'error' && <Alert severity="error" sx={{ mb: 1.5 }}>{notice.message}</Alert>}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography role="status" sx={{ flex: 1, display: 'flex', alignItems: 'center', gap: 0.5 }} color={dirty ? 'text.primary' : 'text.secondary'}>
            {saved && <CheckCircle fontSize="small" color="success" />}
            {dirty ? 'You have unsaved changes' : saved ? notice.message : 'No changes to save'}
          </Typography>
          {dirty && <Button size="large" onClick={onDiscard} disabled={saving}>Discard</Button>}
          <Button size="large" variant="contained" onClick={onSave} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </Box>
      </Box>
    </Box>
  );
}

function PageFooter() {
  return (
    <Box component="footer" sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, mt: 6, pb: 4 }}>
      <Link href={chrome.runtime.getURL('help.html')} target="_blank" rel="noopener">User guide</Link>
      <Link href={chrome.runtime.getURL('privacy-policy.html')} target="_blank" rel="noopener">Privacy policy</Link>
      <Typography color="text.secondary">Version {chrome.runtime.getManifest().version}</Typography>
    </Box>
  );
}

export default function OptionsApp() {
  const [tab, setTab] = useState(0);
  const { askConfirm, confirmDialog } = useConfirm();
  const { draft, dirty, saving, notice, update, save, discard, resetToDefaults, clearEncryptedData } = useSettingsDraft();

  const handleReset = async () => {
    const confirmed = await askConfirm({
      title: 'Reset all settings?',
      message: 'Every field goes back to its default and your API keys are emptied. Nothing is final until you press Save.',
      confirmLabel: 'Reset',
    });
    if (confirmed) resetToDefaults();
  };
  const handleClearData = async () => {
    const confirmed = await askConfirm({
      title: 'Clear encrypted data?',
      message: "Your API keys and recorded sessions will be deleted. This can't be undone.",
      confirmLabel: 'Clear data',
      destructive: true,
    });
    if (confirmed) await clearEncryptedData();
  };

  const fields = draft && { settings: draft, onChange: update };
  const panel = (index: number, children: React.ReactNode) => (
    <TabPanel idPrefix={ID_PREFIX} index={index} value={tab}>{children}</TabPanel>
  );

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Box component="main" sx={{ ...column, flex: 1 }}>
        <Typography variant="h1" sx={{ pt: 6, pb: 2 }}>XHRScribe settings</Typography>
        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs value={tab} onChange={(_, value: number) => setTab(value)} aria-label="Settings sections" variant="scrollable" scrollButtons={false} sx={{ mx: { xs: -0.5, sm: -1.5 } }}>
            {TAB_LABELS.map((label, index) => <Tab key={label} label={label} {...tabProps(ID_PREFIX, index)} />)}
          </Tabs>
        </Box>
        {!fields ? <LoadingFields /> : (
          <>
            {panel(0, <AiSection {...fields} />)}
            {panel(1, <PrivacySection {...fields} />)}
            {panel(2, <FilterSection {...fields} />)}
            {panel(3, <AdvancedSection {...fields} onReset={handleReset} onClearData={handleClearData} />)}
          </>
        )}
        <PageFooter />
      </Box>
      <SaveBar dirty={dirty} saving={saving} notice={notice} onSave={save} onDiscard={discard} />
      {confirmDialog}
    </Box>
  );
}
