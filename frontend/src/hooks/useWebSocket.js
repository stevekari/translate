import { useEffect, useRef, useState, useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Client } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import api from '../api/axios';
import { getWsUrl } from '../utils/apiBaseUrl';
import { sendMessageRest, markConversationAsRead, editMessage as apiEditMessage, deleteMessage as apiDeleteMessage, reactToMessage as apiReactToMessage } from '../api/conversationApi';
import { setUserStatus, setUserStatuses, setTyping, clearTyping } from '../store/slices/presenceSlice';
import { updateMessage, markMessagesAsReadInConv } from '../store/slices/chatSlice';

function getStoredCurrentUserId() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.userId ?? parsed?.id ?? null;
  } catch {
    return null;
  }
}

function broadcastRoomCallSignal(conversationId, signal) {
  if (!signal || !signal.callType || typeof window === 'undefined') return;
  const enriched = signal.conversationId != null ? signal : { conversationId, ...signal };
  if (!window.__giochatCallSignalBuffer) {
    window.__giochatCallSignalBuffer = new Map();
  }
  const callId = enriched.callId;
  if (
    callId &&
    (enriched.callType === 'ice-candidate' ||
      enriched.callType === 'call-answer' ||
      enriched.callType === 'media-toggle' ||
      enriched.callType === 'call-ice-restart-request')
  ) {
    const existing = window.__giochatCallSignalBuffer.get(callId) || [];
    const sigSeq = enriched.signalSeq;
    const isDup = sigSeq != null && existing.some((item) => item.signalSeq === sigSeq);
    if (!isDup && existing.length < 150) {
      existing.push(enriched);
      window.__giochatCallSignalBuffer.set(callId, existing);
      if (window.__giochatCallSignalBuffer.size > 20) {
        const firstKey = window.__giochatCallSignalBuffer.keys().next().value;
        window.__giochatCallSignalBuffer.delete(firstKey);
      }
    }
  }
  window.dispatchEvent(new CustomEvent('giochat-call-signal', { detail: enriched }));
}

export function useWebSocket(conversationId, onMessage, onCallSignal, onReceipt) {
  const dispatch = useDispatch();
  const myStatus = useSelector((state) => state.presence?.myStatus || 'online');
  const clientRef = useRef(null);
  const onMessageRef = useRef(onMessage);
  const onCallSignalRef = useRef(onCallSignal);
  const onReceiptRef = useRef(onReceipt);
  const pendingCallSignalsRef = useRef([]);
  const typingExpiryTimerRef = useRef(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    onCallSignalRef.current = onCallSignal;
  }, [onCallSignal]);

  useEffect(() => {
    onReceiptRef.current = onReceipt;
  }, [onReceipt]);

  useEffect(() => {
    if (!conversationId) return;

    const token = localStorage.getItem('token');

    let disposed = false;

    const client = new Client({
      webSocketFactory: () =>
        new SockJS(getWsUrl(), null, {
          transports: ['websocket', 'xhr-streaming', 'xhr-polling'],
          timeout: 8000,
        }),
      connectHeaders: { Authorization: `Bearer ${token || ''}` },
      beforeConnect: () => {
        const latestToken = localStorage.getItem('token') || '';
        client.connectHeaders = { Authorization: `Bearer ${latestToken}` };
      },
      reconnectDelay: 2000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        if (disposed) return;
        setConnected(true);

        // Presence subscriptions
        client.subscribe('/topic/presence', (frame) => {
          try {
            const body = JSON.parse(frame.body);
            if (body.userId) {
              dispatch(setUserStatus(body));
            }
          } catch (e) {
            console.warn('Presence parse error', e);
          }
        });

        client.subscribe('/topic/presence.list', (frame) => {
          try {
            const body = JSON.parse(frame.body);
            dispatch(setUserStatuses(body));
          } catch (e) {
            console.warn('Presence list parse error', e);
          }
        });

        // Publish my status
        const currentSavedStatus = localStorage.getItem('gio_user_status') || 'online';
        client.publish({
          destination: '/app/presence.status',
          body: JSON.stringify({ status: currentSavedStatus }),
        });
        client.publish({
          destination: '/app/presence.get',
          body: '{}',
        });

        // Main conversation channel
        client.subscribe(`/topic/conversation.${conversationId}`, (frame) => {
          try {
            const body = JSON.parse(frame.body);
            if (body.callType) {
              broadcastRoomCallSignal(conversationId, body);
              onCallSignalRef.current?.(body);
            } else {
              if (body.senderId != null) {
                dispatch(clearTyping({ conversationId, userId: body.senderId }));
              }
              if (body.action === 'MESSAGE_EDIT' || body.action === 'MESSAGE_DELETE' || body.action === 'MESSAGE_REACT') {
                dispatch(updateMessage({ conversationId, message: body }));
              }
              onMessageRef.current?.(body);
            }
          } catch (err) {
            console.warn('Conversation frame error', err);
          }
        });

        // Typing channel (only process the OTHER person's typing, never our own echo)
        client.subscribe(`/topic/conversation.${conversationId}.typing`, (frame) => {
          try {
            const typingData = JSON.parse(frame.body);
            const myId = getStoredCurrentUserId();
            if (!typingData || typingData.userId == null) return;
            if (myId != null && String(typingData.userId) === String(myId)) return;

            dispatch(setTyping(typingData));
            if (typingExpiryTimerRef.current) {
              clearTimeout(typingExpiryTimerRef.current);
              typingExpiryTimerRef.current = null;
            }
            if (typingData.isTyping) {
              typingExpiryTimerRef.current = setTimeout(() => {
                dispatch(clearTyping({ conversationId, userId: typingData.userId }));
              }, 3500);
            }
          } catch (err) {
            console.warn('Typing frame error', err);
          }
        });

        // Read receipts channel
        client.subscribe(`/topic/conversation.${conversationId}.receipts`, (frame) => {
          try {
            const receiptData = JSON.parse(frame.body);
            dispatch(markMessagesAsReadInConv({
              conversationId,
              readerId: receiptData.readerId,
            }));
            onReceiptRef.current?.(receiptData);
          } catch (err) {
            console.warn('Receipt frame error', err);
          }
        });

        // Mark as read on connect
        client.publish({
          destination: '/app/chat.read',
          body: JSON.stringify({ conversationId }),
        });

        pendingCallSignalsRef.current.forEach((signal) => {
          client.publish({
            destination: '/app/call.signal',
            body: JSON.stringify({ conversationId, ...signal }),
          });
        });
        pendingCallSignalsRef.current = [];
      },
      onDisconnect: () => setConnected(false),
      onWebSocketClose: () => setConnected(false),
      onStompError: (frame) => {
        console.error('STOMP error', frame.headers?.['message'], frame.body);
      },
    });

    client.activate();
    clientRef.current = client;

    // Immediately recover WebSocket when device switches Wi-Fi / 4G / hotspot or wakes up
    let reconnectTimer = null;
    const handleNetworkWake = () => {
      if (disposed) return;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      reconnectTimer = window.setTimeout(async () => {
        reconnectTimer = null;
        if (disposed || !clientRef.current) return;
        if (!clientRef.current.connected) {
          try {
            if (clientRef.current.active) {
              await clientRef.current.deactivate();
            }
          } catch (_) {}
          if (!disposed) {
            clientRef.current.activate();
          }
        }
      }, 350);
    };

    const handleVisibilityWake = () => {
      if (document.visibilityState === 'visible') {
        handleNetworkWake();
      }
    };

    const networkInfo = typeof navigator !== 'undefined'
      ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
      : null;
    window.addEventListener('online', handleNetworkWake);
    document.addEventListener('visibilitychange', handleVisibilityWake);
    networkInfo?.addEventListener?.('change', handleNetworkWake);

    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.removeEventListener('online', handleNetworkWake);
      document.removeEventListener('visibilitychange', handleVisibilityWake);
      networkInfo?.removeEventListener?.('change', handleNetworkWake);
      if (client.active) {
        client.deactivate();
      }
      clientRef.current = null;
      pendingCallSignalsRef.current = [];
      setConnected(false);
    };
  }, [conversationId, dispatch]);

  useEffect(() => {
    if (clientRef.current?.connected) {
      clientRef.current.publish({
        destination: '/app/presence.status',
        body: JSON.stringify({ status: myStatus }),
      });
    }
  }, [myStatus]);

  const sendMessage = useCallback(
    (content, replyToId = null, replyToSenderName = null, replyToContent = null) => {
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/chat.send',
          body: JSON.stringify({
            conversationId,
            content,
            replyToId,
            replyToSenderName,
            replyToContent
          }),
        });
        return;
      }

      sendMessageRest(conversationId, content, replyToId, replyToSenderName, replyToContent)
        .then((saved) => onMessageRef.current?.(saved))
        .catch((err) => console.error('Failed to send message', err));
    },
    [conversationId]
  );

  const sendTyping = useCallback(
    (isTyping) => {
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/chat.typing',
          body: JSON.stringify({ conversationId, isTyping }),
        });
      }
    },
    [conversationId]
  );

  const sendReadReceipt = useCallback(() => {
    if (clientRef.current?.connected) {
      clientRef.current.publish({
        destination: '/app/chat.read',
        body: JSON.stringify({ conversationId }),
      });
    } else if (conversationId) {
      markConversationAsRead(conversationId);
    }
  }, [conversationId]);

  const sendEdit = useCallback(
    (messageId, content) => {
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/chat.edit',
          body: JSON.stringify({ conversationId, messageId, content }),
        });
      } else if (messageId) {
        apiEditMessage(messageId, content);
      }
    },
    [conversationId]
  );

  const sendDelete = useCallback(
    (messageId) => {
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/chat.delete',
          body: JSON.stringify({ conversationId, messageId }),
        });
      } else if (messageId) {
        apiDeleteMessage(messageId);
      }
    },
    [conversationId]
  );

  const sendCallSignal = useCallback((signal) => {
    const payload = { conversationId, ...signal };
    if (clientRef.current?.connected) {
      try {
        clientRef.current.publish({
          destination: '/app/call.signal',
          body: JSON.stringify(payload),
        });
        return;
      } catch (err) {
        console.warn('Room WebSocket publish failed, falling back:', err);
      }
    }
    if (typeof window.__giochatPublishCallSignal === 'function' && window.__giochatPublishCallSignal(conversationId, signal)) {
      return;
    }
    // Cross-Wi-Fi HTTPS fallback: deliver offer/answer/ICE candidate immediately via REST even while socket reconnects
    api.post('/api/calls/signal', payload).catch(() => {
      api.post('/calls/signal', payload).catch(() => {
        pendingCallSignalsRef.current.push(signal);
      });
    });
  }, [conversationId]);

  const sendReaction = useCallback(
    (messageId, emoji) => {
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/chat.react',
          body: JSON.stringify({ conversationId, messageId, emoji }),
        });
      } else if (messageId) {
        apiReactToMessage(messageId, emoji).then((updated) => {
          if (updated) {
            onMessageRef.current?.(updated);
          }
        });
      }
    },
    [conversationId]
  );

  return {
    connected,
    sendMessage,
    sendTyping,
    sendReadReceipt,
    sendEdit,
    sendDelete,
    sendReaction,
    sendCallSignal
  };
}
