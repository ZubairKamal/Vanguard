'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { AppNotification, BoardCard, JobDelay } from './types';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
/** socket.io namespace URL: strip the /api suffix from the REST base. */
const SOCKET_URL = API_URL.replace(/\/api\/?$/, '');

export interface JobBoardEvents {
  onCard?: (card: BoardCard) => void;
  onDelay?: (delay: JobDelay) => void;
  onNotification?: (n: AppNotification) => void;
}

/**
 * Connects to the job-board socket namespace. Auth rides on the httpOnly
 * access cookie (withCredentials); the server joins the socket to the
 * caller's company room only. Returns a disconnect function.
 */
export function connectJobBoard(events: JobBoardEvents): () => void {
  const socket: Socket = io(`${SOCKET_URL}/job-board`, {
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });
  socket.on('job-card.updated', (card: BoardCard) => events.onCard?.(card));
  socket.on('delay.created', (delay: JobDelay) => events.onDelay?.(delay));
  socket.on('notification', (n: AppNotification) => events.onNotification?.(n));
  return () => {
    socket.disconnect();
  };
}

/** React hook: keeps a live socket for the mounted component. */
export function useJobBoardSocket(events: JobBoardEvents) {
  const ref = useRef(events);
  ref.current = events;
  useEffect(() => connectJobBoard({
    onCard: (c) => ref.current.onCard?.(c),
    onDelay: (d) => ref.current.onDelay?.(d),
    onNotification: (n) => ref.current.onNotification?.(n),
  }), []);
}
