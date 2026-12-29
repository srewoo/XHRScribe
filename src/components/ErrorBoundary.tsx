import React, { Component, ErrorInfo, ReactNode } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { layout } from '@/designTokens';
import { CodePane } from '@/components/ui/CodePane';
import { Disclosure } from '@/components/ui/Disclosure';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null
    };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      errorInfo: null
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Error Boundary caught:', error, errorInfo);

    this.setState({
      error,
      errorInfo
    });

    // Call custom error handler if provided
    if (this.props.onError) {
      this.props.onError(error, errorInfo);
    }

    // Log to external service if needed
    this.logErrorToService(error, errorInfo);
  }

  private logErrorToService(error: Error, errorInfo: ErrorInfo) {
    // Could send to external logging service
    try {
      chrome.storage.local.get(['errorLogs'], (result) => {
        const logs = result.errorLogs || [];
        logs.push({
          timestamp: new Date().toISOString(),
          error: {
            message: error.message,
            stack: error.stack
          },
          componentStack: errorInfo.componentStack
        });

        // Keep only last 50 errors
        const trimmedLogs = logs.slice(-50);
        chrome.storage.local.set({ errorLogs: trimmedLogs });
      });
    } catch (e) {
      console.error('Failed to log error:', e);
    }
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null
    });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return <>{this.props.fallback}</>;
      }

      const { error, errorInfo } = this.state;
      const details = [error?.stack, errorInfo?.componentStack].filter(Boolean).join('\n');
      return (
        <Box role="alert" sx={{ p: 3, maxWidth: layout.settingsWidth }}>
          <Typography variant="h2" component="h1">Something went wrong</Typography>
          <Typography color="text.secondary" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
            {error?.message || 'The panel stopped unexpectedly.'}
          </Typography>
          <Button variant="contained" size="large" onClick={this.handleReset} sx={{ my: 3 }}>Try again</Button>
          {details && (
            <Disclosure title="Technical details">
              <CodePane label="Include this when you report the problem">{details}</CodePane>
            </Disclosure>
          )}
        </Box>
      );
    }

    return this.props.children;
  }
}
