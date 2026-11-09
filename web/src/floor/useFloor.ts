import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../api';

/**
 * The live floor: fetched once, refetched whenever the server says something
 * changed (from any staff screen), and every 30 s so waiting times stay current.
 */
export function useFloor() {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(true);

  useEffect(() => {
    const socket = io({ path: '/socket.io', transports: ['websocket'] });
    socket.on('connect', () => {
      setConnected(true);
      // Catch up on anything missed while disconnected.
      queryClient.invalidateQueries({ queryKey: ['floor'] });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    socket.on('floor:changed', () => queryClient.invalidateQueries({ queryKey: ['floor'] }));
    return () => {
      socket.close();
    };
  }, [queryClient]);

  const floor = useQuery({ queryKey: ['floor'], queryFn: api.floor, refetchInterval: 30_000 });
  return { floor, connected };
}
