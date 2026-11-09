import { Alert, Button, Center, Stack, Text } from '@mantine/core';
import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * If a screen hits an unexpected error, show a way back instead of a blank page,
 * so staff at the entrance are never stuck. The data is safe on the server.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Center h="100vh" p="md">
        <Stack maw={420}>
          <Alert color="red" title="Something went wrong on this screen">
            <Text size="sm">Nothing has been lost: the queue and tables are saved on the server. Reload to continue.</Text>
          </Alert>
          <Button onClick={() => window.location.reload()}>Reload</Button>
          <Text size="xs" c="dimmed">
            {this.state.error.message}
          </Text>
        </Stack>
      </Center>
    );
  }
}
