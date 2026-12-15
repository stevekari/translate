import { createSlice } from '@reduxjs/toolkit';

const initialMyStatus = localStorage.getItem('gio_user_status') || 'online';

function purgeTypingForUser(state, targetUserId) {
  if (targetUserId == null || !state.typing) return;
  const idStr = String(targetUserId);
  Object.keys(state.typing).forEach((convKey) => {
    if (String(state.typing[convKey]?.userId) === idStr) {
      delete state.typing[convKey];
    }
  });
}

const presenceSlice = createSlice({
  name: 'presence',
  initialState: {
    userStatuses: {}, // { [userId]: { status: 'online'|'busy'|'offline', online: boolean, lastSeen: timestamp, displayName: string } }
    onlineIds: [],
    lastSeen: {}, // { [userId]: timestamp }
    myStatus: initialMyStatus,
    typing: {}, // { [conversationId]: { userId, username, isTyping: boolean, timestamp: number } }
  },
  reducers: {
    setUserStatus: (state, action) => {
      const payload = action.payload;
      if (!payload || !payload.userId) return;
      const userId = String(payload.userId);
      const isOnline = payload.online !== undefined ? Boolean(payload.online) : payload.status !== 'offline';
      const status = payload.status || (isOnline ? 'online' : 'offline');
      const lastSeen = payload.lastSeen || (isOnline ? null : Date.now());

      state.userStatuses[userId] = {
        status,
        online: isOnline,
        lastSeen: lastSeen || state.userStatuses[userId]?.lastSeen,
        displayName: payload.displayName || state.userStatuses[userId]?.displayName,
        username: payload.username || state.userStatuses[userId]?.username,
      };

      if (isOnline) {
        if (!state.onlineIds.some((i) => String(i) === userId)) {
          state.onlineIds.push(payload.userId);
        }
      } else {
        state.onlineIds = state.onlineIds.filter((i) => String(i) !== userId);
        purgeTypingForUser(state, userId);
        if (lastSeen) {
          state.lastSeen[userId] = lastSeen;
        }
      }
    },
    setUserStatuses: (state, action) => {
      const statuses = action.payload || {};
      Object.entries(statuses).forEach(([userId, val]) => {
        const idStr = String(userId);
        if (typeof val === 'string') {
          const isOnline = val !== 'offline';
          state.userStatuses[idStr] = {
            status: val,
            online: isOnline,
            lastSeen: state.lastSeen[idStr] || null,
          };
          if (isOnline) {
            if (!state.onlineIds.some((i) => String(i) === idStr)) {
              state.onlineIds.push(userId);
            }
          } else {
            state.onlineIds = state.onlineIds.filter((i) => String(i) !== idStr);
            purgeTypingForUser(state, idStr);
          }
        } else if (val && typeof val === 'object') {
          const isOnline = val.online !== undefined ? Boolean(val.online) : val.status !== 'offline';
          state.userStatuses[idStr] = {
            status: val.status || (isOnline ? 'online' : 'offline'),
            online: isOnline,
            lastSeen: val.lastSeen || state.lastSeen[idStr] || null,
            displayName: val.displayName,
          };
          if (isOnline) {
            if (!state.onlineIds.some((i) => String(i) === idStr)) {
              state.onlineIds.push(userId);
            }
          } else {
            state.onlineIds = state.onlineIds.filter((i) => String(i) !== idStr);
            purgeTypingForUser(state, idStr);
          }
          if (val.lastSeen) {
            state.lastSeen[idStr] = val.lastSeen;
          }
        }
      });
    },
    setMyStatus: (state, action) => {
      state.myStatus = action.payload;
      localStorage.setItem('gio_user_status', action.payload);
    },
    setOnlineUsers: (state, action) => {
      state.onlineIds = action.payload || [];
    },
    userCameOnline: (state, action) => {
      const id = String(action.payload.userId || action.payload);
      if (!state.onlineIds.some((i) => String(i) === id)) state.onlineIds.push(id);
      state.userStatuses[id] = {
        ...state.userStatuses[id],
        status: 'online',
        online: true,
      };
    },
    userWentOffline: (state, action) => {
      const userId = String(action.payload.userId || action.payload);
      const lastSeen = action.payload.lastSeen || Date.now();
      state.onlineIds = state.onlineIds.filter((i) => String(i) !== userId);
      state.userStatuses[userId] = {
        ...state.userStatuses[userId],
        status: 'offline',
        online: false,
        lastSeen,
      };
      state.lastSeen[userId] = lastSeen;
      purgeTypingForUser(state, userId);
    },
    setTyping: (state, action) => {
      const { conversationId, userId, username, isTyping } = action.payload || {};
      if (conversationId == null || userId == null) return;
      const convKey = String(conversationId);
      const uidStr = String(userId);

      if (isTyping) {
        // Never mark a user as typing if presence reports them offline
        const knownStatus = state.userStatuses[uidStr];
        if (knownStatus && knownStatus.online === false) {
          delete state.typing[convKey];
          return;
        }
        state.typing[convKey] = {
          userId,
          username,
          isTyping: true,
          timestamp: Date.now(),
        };
      } else {
        const current = state.typing[convKey];
        if (current && String(current.userId) === uidStr) {
          delete state.typing[convKey];
        }
      }
    },
    clearTyping: (state, action) => {
      const { conversationId, userId } = action.payload || {};
      if (conversationId == null) return;
      const convKey = String(conversationId);
      if (userId != null) {
        const current = state.typing[convKey];
        if (current && String(current.userId) !== String(userId)) {
          return;
        }
      }
      delete state.typing[convKey];
    },
  },
});

export const {
  setUserStatus,
  setUserStatuses,
  setMyStatus,
  setOnlineUsers,
  userCameOnline,
  userWentOffline,
  setTyping,
  clearTyping,
} = presenceSlice.actions;

export default presenceSlice.reducer;
