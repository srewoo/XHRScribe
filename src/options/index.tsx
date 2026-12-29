import React from 'react';
import ReactDOM from 'react-dom/client';
import OptionsApp from './OptionsApp';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ThemedProvider } from '@/components/ThemedProvider';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

root.render(
  <React.StrictMode>
    <ThemedProvider>
      <ErrorBoundary>
        <OptionsApp />
      </ErrorBoundary>
    </ThemedProvider>
  </React.StrictMode>
);
