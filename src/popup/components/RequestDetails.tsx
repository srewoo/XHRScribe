import React from 'react';
import { Box, Typography } from '@mui/material';
import { CodePane } from '@/components/ui/CodePane';
import { NetworkRequest } from '@/types';
import { asText } from '@/utils/format';
import WebSocketDetail from './WebSocketDetail';
import ProtobufDetail from './ProtobufDetail';

function ResponseBody({ request }: { request: NetworkRequest }) {
  if (!request.responseBody) return null;
  if (request.type === 'gRPC') {
    const contentType = request.responseHeaders?.['content-type'] || request.responseHeaders?.['Content-Type'];
    return <ProtobufDetail data={asText(request.responseBody)} contentType={contentType} />;
  }
  if (request.type === 'WebSocket' && Array.isArray(request.responseBody)) {
    return <WebSocketDetail frames={request.responseBody} />;
  }
  return <CodePane label="Response body">{asText(request.responseBody)}</CodePane>;
}

export default function RequestDetails({ request }: { request: NetworkRequest }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2, pt: 1, pb: 3 }}>
      <Box>
        <Typography variant="caption" color="text.secondary" component="p">{request.type} URL</Typography>
        <Typography variant="monoSmall" component="p" sx={{ overflowWrap: 'anywhere' }}>{request.url}</Typography>
      </Box>
      {request.requestHeaders && <CodePane label="Request headers">{asText(request.requestHeaders)}</CodePane>}
      {request.requestBody && <CodePane label="Request body">{asText(request.requestBody)}</CodePane>}
      <ResponseBody request={request} />
    </Box>
  );
}
