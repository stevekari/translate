import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Client } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import api from '../api/axios';
import { getMyConversations } from '../api/conversationApi';
import { getWsUrl } from '../utils/apiBaseUrl';
import { setUserStatus, setUserStatuses, setTyping, clearTyping } from '../store/slices/presenceSlice';
import { addMessage, updateMessage, markMessagesAsReadInConv, setConversations as setReduxConversations } from '../store/slices/chatSlice';
import { callSounds } from '../utils/callSounds';

function bufferAndBroadcastCallSignal(signal) {
  if (!signal || !signal.callType || typeof window === 'undefined') return;
  if (!window.__giochatCallSignalBuffer) {
    window.__giochatCallSignalBuffer = new Map();
  }
  const callId = signal.callId;
  if (
    callId &&
    (signal.callType === 'ice-candidate' ||
      signal.callType === 'call-answer' ||
      signal.callType === 'media-toggle' ||
      signal.callType === 'call-ice-restart-request')
  ) {
    const existing = window.__giochatCallSignalBuffer.get(callId) || [];
    const sigSeq = signal.signalSeq;
    const isDup = sigSeq != null && existing.some((item) => item.signalSeq === sigSeq);
    if (!isDup && existing.length < 150) {
      existing.push(signal);
      window.__giochatCallSignalBuffer.set(callId, existing);
      if (window.__giochatCallSignalBuffer.size > 20) {
        const firstKey = window.__giochatCallSignalBuffer.keys().next().value;
        window.__giochatCallSignalBuffer.delete(firstKey);
      }
    }
  }
  window.dispatchEvent(new CustomEvent('giochat-call-signal', { detail: signal }));
}

export function useIncomingCallNotifications(userId, onMessage) {
  const dispatch = useDispatch();
  const myStatus = useSelector((state) => state.presence?.myStatus || 'online');
  const clientRef = useRef(null);
  const onMessageRef = useRef(onMessage);
  const subscriptionsRef = useRef(new Map());
  const conversationsRef = useRef([]);
  const acceptedOrDismissedCallIdsRef = useRef(new Set());
  const [incomingCall, setIncomingCall] = useState(null);
  const [conversations, setConversations] = useState([]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;

    getMyConversations()
      .then((items) => {
        if (!cancelled) {
          const safeItems = Array.isArray(items) ? items : [];
          setConversations(safeItems);
          dispatch(setReduxConversations(safeItems));
        }
      })
      .catch(() => {
        if (!cancelled) setConversations([]);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const syncSubscriptions = useCallback(
    (client, convList = conversationsRef.current) => {
      if (!client?.connected || !userId) return;

      (Array.isArray(convList) ? convList : []).forEach((conversation) => {
        const convId = String(conversation.conversationId);
        if (subscriptionsRef.current.has(convId)) return;

        // Main conversation channel (messages, calls, edits, deletes)
        const sub = client.subscribe(`/topic/conversation.${convId}`, (frame) => {
          try {
            const signal = JSON.parse(frame.body);
            if (!signal.callType) {
              if (signal.action === 'MESSAGE_EDIT' || signal.action === 'MESSAGE_DELETE') {
                dispatch(updateMessage({ conversationId: convId, message: signal }));
              }
              onMessageRef.current?.(signal);
              return;
            }
            if (signal.callType === 'ice-candidate' && String(signal.senderId) !== String(userId)) {
              bufferAndBroadcastCallSignal({ ...signal, conversationId: conversation.conversationId });
              setIncomingCall((currentCall) => {
                if (!currentCall || currentCall.callId !== signal.callId) return currentCall;
                return {
                  ...currentCall,
                  pendingIceCandidates: [
                    ...(currentCall.pendingIceCandidates || []),
                    signal.candidate,
                  ],
                };
              });
              return;
            }

            if (signal.callType === 'call-end') {
              bufferAndBroadcastCallSignal({ ...signal, conversationId: conversation.conversationId });
              callSounds.stop();
              callSounds.playEndedSound();
              setIncomingCall(null);
              return;
            }

            if (signal.callType === 'call-answer') {
              bufferAndBroadcastCallSignal({ ...signal, conversationId: conversation.conversationId });
              setIncomingCall(null);
              return;
            }

            if (
              signal.callType === 'media-toggle' ||
              signal.callType === 'call-ice-restart-request' ||
              signal.callType === 'call-received' ||
              signal.callType === 'call-caption'
            ) {
              bufferAndBroadcastCallSignal({ ...signal, conversationId: conversation.conversationId });
              return;
            }

            if (signal.callType === 'call-offer' && String(signal.senderId) !== String(userId)) {
              const enrichedOffer = {
                ...signal,
                conversationId: conversation.conversationId,
                friend: conversation.otherUser,
              };
              bufferAndBroadcastCallSignal(enrichedOffer);
              if (signal.renegotiate || acceptedOrDismissedCallIdsRef.current.has(signal.callId)) {
                return;
              }
              if (client.connected) {
                client.publish({
                  destination: '/app/call.signal',
                  body: JSON.stringify({
                    conversationId: conversation.conversationId,
                    callType: 'call-received',
                    callId: signal.callId,
                    mediaType: signal.mediaType,
                  }),
                });
              }
              setIncomingCall(enrichedOffer);
            }
          } catch (err) {
            console.warn('Signal parsing error', err);
          }
        });

        // Typing channel
        const typingSub = client.subscribe(`/topic/conversation.${convId}.typing`, (frame) => {
          try {
            const typingData = JSON.parse(frame.body);
            if (String(typingData.userId) !== String(userId)) {
              dispatch(setTyping(typingData));
            }
          } catch (err) {
            console.warn('Typing parse error', err);
          }
        });

        // Read receipts channel
        const receiptsSub = client.subscribe(`/topic/conversation.${convId}.receipts`, (frame) => {
          try {
            const receiptData = JSON.parse(frame.body);
            dispatch(markMessagesAsReadInConv({
              conversationId: convId,
              readerId: receiptData.readerId,
            }));
          } catch (err) {
            console.warn('Receipts parse error', err);
          }
        });

        subscriptionsRef.current.set(convId, {
          unsubscribe: () => {
            try { sub.unsubscribe(); } catch (_) {}
            try { typingSub.unsubscribe(); } catch (_) {}
            try { receiptsSub.unsubscribe(); } catch (_) {}
          }
        });
      });
    },
    [userId, dispatch]
  );

  // Stable single-connection lifecycle
  useEffect(() => {
    if (!userId) return undefined;
    const token = localStorage.getItem('token');
    if (!token) return undefined;

    let isSubscribed = true;

    const client = new Client({
      webSocketFactory: () =>
        new SockJS(getWsUrl(), null, {
          transports: ['websocket', 'xhr-streaming', 'xhr-polling'],
          timeout: 8000,
        }),
      connectHeaders: { Authorization: `Bearer ${token}` },
      beforeConnect: () => {
        const latestToken = localStorage.getItem('token') || token;
        client.connectHeaders = { Authorization: `Bearer ${latestToken}` };
      },
      reconnectDelay: 2000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      onConnect: () => {
        if (!isSubscribed) return;

        // Global presence updates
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

        // Full presence list
        client.subscribe('/topic/presence.list', (frame) => {
          try {
            const body = JSON.parse(frame.body);
            dispatch(setUserStatuses(body));
          } catch (e) {
            console.warn('Presence list parse error', e);
          }
        });

        // Publish my initial presence status
        const currentSavedStatus = localStorage.getItem('gio_user_status') || 'online';
        client.publish({
          destination: '/app/presence.status',
          body: JSON.stringify({ status: currentSavedStatus }),
        });
        client.publish({
          destination: '/app/presence.get',
          body: '{}',
        });

        // User-specific direct message updates (ensures 100% instant real-time message delivery without refresh)
        client.subscribe(`/topic/user.${userId}.messages`, (frame) => {
          try {
            const message = JSON.parse(frame.body);
            if (message && message.conversationId) {
              if (message.action === 'MESSAGE_EDIT' || message.action === 'MESSAGE_DELETE') {
                dispatch(updateMessage({ conversationId: String(message.conversationId), message }));
              } else {
                dispatch(addMessage({ conversationId: String(message.conversationId), message }));
              }
              onMessageRef.current?.(message);
            }
          } catch (e) {
            console.warn('User direct message update error', e);
          }
        });

        // User-specific real-time notifications (Post likes, comment likes, comments, friend requests)
        client.subscribe(`/topic/user.${userId}.notifications`, (frame) => {
          try {
            const notif = JSON.parse(frame.body);
            if (notif) {
              window.dispatchEvent(new CustomEvent('giochat-notification', { detail: notif }));
              window.dispatchEvent(new CustomEvent('tranchat-notification', { detail: notif }));

              // Instantly refresh conversations & friend requests on real-time request/acceptance
              if (notif.type === 'FRIEND_REQUEST' || notif.type === 'FRIEND_ACCEPT' || notif.type === 'FRIEND_DECLINE') {
                getMyConversations().then((items) => {
                  const safeItems = Array.isArray(items) ? items : [];
                  setConversations(safeItems);
                  dispatch(setReduxConversations(safeItems));
                  window.dispatchEvent(new CustomEvent('giochat-conversations-updated', { detail: safeItems }));
                }).catch(() => {});
              }
            }
          } catch (e) {
            console.warn('Notification parse error', e);
          }
        });

        // User-specific conversation updates (friend requests sent/received/accepted/declined & message previews)
        client.subscribe(`/topic/user.${userId}.conversations`, (frame) => {
          try {
            const data = JSON.parse(frame.body);
            if (data && data.conversationId && data.content) {
              if (data.action === 'MESSAGE_EDIT' || data.action === 'MESSAGE_DELETE') {
                dispatch(updateMessage({ conversationId: String(data.conversationId), message: data }));
              } else {
                dispatch(addMessage({ conversationId: String(data.conversationId), message: data }));
              }
              onMessageRef.current?.(data);
            }
            // Always sync both local subscriptions and Redux store for zero-refresh friend requests
            getMyConversations().then((items) => {
              const safeItems = Array.isArray(items) ? items : [];
              setConversations(safeItems);
              dispatch(setReduxConversations(safeItems));
              window.dispatchEvent(new CustomEvent('giochat-conversations-updated', { detail: safeItems }));
            }).catch(() => {});
          } catch (e) {
            console.warn('User conversation update error', e);
          }
        });

        // User-specific typing events
        client.subscribe(`/topic/user.${userId}.typing`, (frame) => {
          try {
            const typingData = JSON.parse(frame.body);
            if (String(typingData.userId) !== String(userId)) {
              dispatch(setTyping(typingData));
            }
          } catch (err) {
            console.warn('User typing update error', err);
          }
        });

        // User-specific direct call signaling (guarantees instant call delivery across all pages)
        client.subscribe(`/topic/user.${userId}.calls`, (frame) => {
          try {
            const signal = JSON.parse(frame.body);
            if (!signal || !signal.callType) return;
            if (String(signal.senderId) === String(userId)) return;

            bufferAndBroadcastCallSignal(signal);

            if (signal.callType === 'ice-candidate') {
              setIncomingCall((currentCall) => {
                if (!currentCall || currentCall.callId !== signal.callId) return currentCall;
                return {
                  ...currentCall,
                  pendingIceCandidates: [
                    ...(currentCall.pendingIceCandidates || []),
                    signal.candidate,
                  ],
                };
              });
              return;
            }

            if (signal.callType === 'call-end') {
              callSounds.stop();
              callSounds.playEndedSound();
              setIncomingCall(null);
              return;
            }

            if (signal.callType === 'call-answer') {
              setIncomingCall(null);
              return;
            }

            if (signal.callType === 'call-offer') {
              if (signal.renegotiate || acceptedOrDismissedCallIdsRef.current.has(signal.callId)) {
                return;
              }
              if (client.connected && signal.conversationId) {
                client.publish({
                  destination: '/app/call.signal',
                  body: JSON.stringify({
                    conversationId: signal.conversationId,
                    callType: 'call-received',
                    callId: signal.callId,
                    mediaType: signal.mediaType,
                  }),
                });
              }

              // Resolve friend details from conversationsRef so it is never stale
              const foundConv = conversationsRef.current.find(
                (c) => String(c.conversationId) === String(signal.conversationId)
              );
              const friend = foundConv?.otherUser || signal.friend || {
                displayName: signal.callerName || 'Friend',
                username: signal.callerUsername || 'user',
                avatarUrl: signal.callerAvatarUrl || null,
              };

              setIncomingCall({ ...signal, friend });
            }
          } catch (err) {
            console.warn('User direct call signal error', err);
          }
        });

        window.__giochatPublishCallSignal = (convId, signal) => {
          if (!client.connected || !convId) return false;
          client.publish({
            destination: '/app/call.signal',
            body: JSON.stringify({ conversationId: convId, ...signal }),
          });
          return true;
        };

        syncSubscriptions(client);
      },
      onDisconnect: () => {
        if (typeof window !== 'undefined') {
          window.__giochatPublishCallSignal = null;
        }
      },
      onStompError: () => {},
    });

    client.activate();
    clientRef.current = client;

    // Auto-recover global call/message socket when device changes Wi-Fi / cellular network or returns to foreground
    let wakeTimer = null;
    const handleGlobalSocketWake = () => {
      if (!isSubscribed) return;
      if (wakeTimer) window.clearTimeout(wakeTimer);
      wakeTimer = window.setTimeout(async () => {
        wakeTimer = null;
        if (!isSubscribed || !clientRef.current) return;
        if (!clientRef.current.connected) {
          try {
            if (clientRef.current.active) {
              await clientRef.current.deactivate();
            }
          } catch (_) {}
          if (isSubscribed) {
            clientRef.current.activate();
          }
        }
      }, 350);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleGlobalSocketWake();
      }
    };

    const netConn = typeof navigator !== 'undefined'
      ? (navigator.connection || navigator.mozConnection || navigator.webkitConnection)
      : null;
    window.addEventListener('online', handleGlobalSocketWake);
    document.addEventListener('visibilitychange', handleVisibility);
    netConn?.addEventListener?.('change', handleGlobalSocketWake);

    return () => {
      isSubscribed = false;
      if (wakeTimer) window.clearTimeout(wakeTimer);
      window.removeEventListener('online', handleGlobalSocketWake);
      document.removeEventListener('visibilitychange', handleVisibility);
      netConn?.removeEventListener?.('change', handleGlobalSocketWake);
      if (typeof window !== 'undefined') {
        window.__giochatPublishCallSignal = null;
      }
      subscriptionsRef.current.forEach((sub) => {
        try {
          sub.unsubscribe();
        } catch (_) {}
      });
      subscriptionsRef.current.clear();
      if (client.active) {
        client.deactivate();
      }
      clientRef.current = null;
    };
  }, [userId, dispatch, syncSubscriptions]);

  // Keep conversation topics in sync as new conversations are loaded
  useEffect(() => {
    if (clientRef.current?.connected) {
      syncSubscriptions(clientRef.current, conversations);
    }
  }, [conversations, syncSubscriptions]);

  // Broadcast when myStatus changes
  useEffect(() => {
    if (clientRef.current?.connected) {
      clientRef.current.publish({
        destination: '/app/presence.status',
        body: JSON.stringify({ status: myStatus }),
      });
    }
  }, [myStatus]);

  const dismissCall = useCallback(() => {
    setIncomingCall((prev) => {
      if (prev?.callId) {
        acceptedOrDismissedCallIdsRef.current.add(prev.callId);
      }
      return null;
    });
  }, []);

  const declineCall = useCallback(() => {
    if (incomingCall) {
      const declinePayload = {
        conversationId: incomingCall.conversationId,
        callType: 'call-end',
        callId: incomingCall.callId,
        callerId: incomingCall.friend?.id || incomingCall.senderId,
        mediaType: incomingCall.mediaType,
        status: 'missed',
      };
      if (clientRef.current?.connected) {
        clientRef.current.publish({
          destination: '/app/call.signal',
          body: JSON.stringify(declinePayload),
        });
      } else {
        api.post('/api/calls/signal', declinePayload).catch(() => {
          api.post('/calls/signal', declinePayload).catch(() => {});
        });
      }
    }
    if (incomingCall?.callId) {
      acceptedOrDismissedCallIdsRef.current.add(incomingCall.callId);
    }
    setIncomingCall(null);
  }, [incomingCall]);

  useEffect(() => {
    if (!incomingCall) return undefined;
    const timeoutId = window.setTimeout(() => {
      declineCall();
    }, 55000);
    return () => window.clearTimeout(timeoutId);
  }, [incomingCall?.callId, declineCall]);

  return { incomingCall, dismissCall, declineCall, clientRef };
}
