import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircleOutline';
import ErrorIcon from '@mui/icons-material/ErrorOutline';
import HelpOutline from '@mui/icons-material/HelpOutline';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { layout, target } from '@/designTokens';
import { CodePane } from '@/components/ui/CodePane';
import { StatusCode } from '@/components/ui/HttpLabels';

// Shape of a single active-scan finding (extracted from GeneratePanel, plan.md 3.7).
export interface SecurityFinding {
  testName: string;
  status: string;
  details: string;
  responseStatus: number;
  severity?: string;
  description?: string;
  owaspReference?: string;
  method?: string;
  url?: string;
  payload?: string;
  evidence?: string;
  confidence?: string;
  remediation?: string;
}

interface SecurityFindingsProps {
  results: SecurityFinding[];
  expanded: number | null;
  onToggle: (index: number | null) => void;
}

function FindingIcon({ status }: { status: string }) {
  if (status === 'vulnerable') return <ErrorIcon color="error" titleAccess="Vulnerable" />;
  if (status === 'safe') return <CheckCircle color="success" titleAccess="Safe" />;
  return <HelpOutline color="action" titleAccess={status} />;
}

function FindingDetails({ finding }: { finding: SecurityFinding }) {
  const facts: Array<[string, string | undefined]> = [
    ['Endpoint', [finding.method, finding.url].filter(Boolean).join(' ')],
    ['Why it was flagged', finding.evidence],
    ['How to fix it', finding.remediation],
    ['Confidence', finding.confidence],
    ['OWASP', finding.owaspReference],
  ];
  return (
    <Box sx={{ pl: 3.5, pb: 2, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
      {finding.description && <Typography>{finding.description}</Typography>}
      {facts.filter(([, value]) => value).map(([label, value]) => (
        <Box key={label}>
          <Typography variant="caption" color="text.secondary" component="p">{label}</Typography>
          <Typography sx={{ overflowWrap: 'anywhere' }}>{value}</Typography>
        </Box>
      ))}
      {finding.payload && <CodePane label="Payload sent" wrap>{finding.payload}</CodePane>}
    </Box>
  );
}

/**
 * Renders the collapsible list of security-scan findings. Presentational only:
 * all state lives in the parent. (plan.md 3.7)
 */
export function SecurityFindings({ results, expanded, onToggle }: SecurityFindingsProps) {
  if (results.length === 0) return null;
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: 2, maxHeight: layout.scrollRegion, overflow: 'auto' }}>
      {results.map((finding, index) => {
        const isOpen = expanded === index;
        const severity = finding.status === 'vulnerable' ? finding.severity : undefined;
        return (
          <Box component="li" key={index} sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <ButtonBase
              aria-expanded={isOpen}
              onClick={() => onToggle(isOpen ? null : index)}
              sx={{ width: '100%', minHeight: target.primary, gap: 1, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' }, '&.Mui-focusVisible': { outlineOffset: -2 } }}
            >
              <FindingIcon status={finding.status} />
              <Typography component="span" noWrap title={finding.testName} sx={{ flex: 1, minWidth: 0 }}>{finding.testName}</Typography>
              {severity && <Typography component="span" sx={{ flexShrink: 0, fontWeight: 'fontWeightBold' }}>{severity}</Typography>}
              <StatusCode status={finding.responseStatus} />
              <ExpandMore color="action" sx={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: (t) => t.transitions.create('transform') }} />
            </ButtonBase>
            {isOpen && <FindingDetails finding={finding} />}
          </Box>
        );
      })}
    </Box>
  );
}
