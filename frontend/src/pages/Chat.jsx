import React, { useState, useEffect, useRef } from 'react';
import { 
  Search, 
  Send, 
  Smile, 
  Lock, 
  Clock, 
  User, 
  UserPlus,
  Users,
  X, 
  ArrowLeft, 
  AlertCircle, 
  CheckCircle2, 
  CreditCard, 
  Swords, 
  Check, 
  ChevronRight,
  Sparkles,
  QrCode,
  ShieldCheck,
  CheckCheck,
  Phone,
  PhoneOff,
  RotateCcw,
  Loader2
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAuth } from '../context/AuthContext';
import { useSecretChat } from '../context/SecretChatContext';
import api from '../services/api';
import { parseUtcDate, getDateSeparatorLabel, groupMessagesWithSeparators } from '../utils/chatDateUtils';

const CHESS_EMOJIS = [
  '♟️', '♞', '♝', '♜', '♛', '♚', '⚔️', '👑', '🏆', '🎯', '🧠', '♟',
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '🥹', '😊', '😇', '🙂',
  '🙃', '😉', '😍', '🥰', '😘', '😋', '😎', '🤓', '🤔', '🫡', '🤗', '🥳',
  '😴', '😭', '😤', '😱', '🤯', '😬', '🙄', '🤫', '🤭', '🫠', '😇', '🤩',
  '👍', '👎', '👏', '🙌', '🤝', '🙏', '💪', '✌️', '🤞', '👌', '🫶', '👋',
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '💕', '💖', '💯',
  '🔥', '✨', '⭐', '🌟', '💫', '🎉', '🎊', '🎁', '🎈', '💡', '🚀', '⚡',
  '🌈', '☀️', '🌙', '☕', '🍕', '🍰', '🍿', '⚽', '🏀', '🎮', '🎵', '📸',
];

const QUICK_PROMPTS = [
  '♞ Analyze opening moves',
  '🛡️ Defend king tactics',
  '🎯 Great game earlier!',
];

const EMPTY_FRIENDS = [];

// parseUtcDate imported from chatDateUtils

const formatMessageTime = (message) => {
  const rawCreatedAt = message?.createdAt;
  if (rawCreatedAt) {
    // API timestamps are UTC. Treat legacy naive ISO values as UTC too.
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawCreatedAt);
    const date = new Date(hasTimezone ? rawCreatedAt : `${rawCreatedAt}Z`);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(date);
    }
  }
  return message?.timestamp || 'Recently';
};

const formatLastSeen = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const time = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  const day = date.toDateString() === new Date().toDateString()
    ? 'today'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  return `Last seen ${day} at ${time}`;
};

// Module-level session memory cache keyed by canonical room key `${userId1}:${userId2}` (sorted UUIDs)
const conversationCache = new Map();

export const clearChatConversationCache = () => {
  conversationCache.clear();
};

export const getConversationCacheKey = (userId, friendId) => {
  if (!userId || !friendId) return null;
  return [String(userId), String(friendId)].sort().join(':');
};

export const mergeMessages = (existingMessages = [], incomingMessages = []) => {
  const map = new Map();
  const cids = new Map();

  const upsert = (msg) => {
    if (!msg) return;
    const cid = msg.clientMessageId || msg.client_message_id;
    const sId = msg.id;

    let existingKey = null;
    if (cid && cids.has(cid)) {
      existingKey = cids.get(cid);
    } else if (sId && map.has(sId)) {
      existingKey = sId;
    }

    if (existingKey && map.has(existingKey)) {
      const existing = map.get(existingKey);
      const isServerId = sId && !String(sId).startsWith('c_');
      const merged = {
        ...existing,
        ...msg,
        id: isServerId ? sId : existing.id,
        status: isServerId ? 'sent' : (msg.status || existing.status || 'sent'),
      };
      map.set(existingKey, merged);
      if (isServerId && existingKey !== sId) {
        map.delete(existingKey);
        map.set(sId, merged);
        if (cid) cids.set(cid, sId);
      }
    } else {
      const isServerId = sId && !String(sId).startsWith('c_');
      const key = isServerId ? sId : (cid || sId || `m_${Math.random()}`);
      const entry = {
        ...msg,
        status: msg.status || (isServerId ? 'sent' : 'pending'),
      };
      map.set(key, entry);
      if (cid) cids.set(cid, key);
      if (isServerId) map.set(sId, entry);
    }
  };

  for (const m of existingMessages) {
    upsert(m);
  }
  for (const m of incomingMessages) {
    upsert(m);
  }

  const result = Array.from(new Set(map.values()));
  result.sort((a, b) => {
    const timeA = (a.createdAt ? parseUtcDate(a.createdAt)?.getTime() : null) || 0;
    const timeB = (b.createdAt ? parseUtcDate(b.createdAt)?.getTime() : null) || 0;
    if (timeA !== timeB) return timeA - timeB;
    return String(a.id || a.clientMessageId || '').localeCompare(String(b.id || b.clientMessageId || ''));
  });

  return result;
};

export default function Chat({
  onNavigate,
  embedded = false,
  inPlaceFriend = null,
  onCloseInPlace = null,
}) {
  const { 
    user, 
    token, 
    friendsList = EMPTY_FRIENDS,
    friendNotifications = [],
    sendFriendRequest,
    respondFriendRequest,
    sendMatchChallenge,
    fetchFriendsAndNotifications,
    activeOnlineMatch,
    setActiveOnlineMatch
  } = useAuth();

  const { isChatUnlocked: contextUnlocked, timeRemaining: contextRemaining, formattedTime: contextFormattedTime, unlockSecretChat, expiresAt: contextExpiresAt, unlockReason: contextUnlockReason } = useSecretChat ? (useSecretChat() || {}) : {};

  // Selected Friend in Chat
  const isSelfId = React.useCallback((id) => {
    if (!id || !user) return false;
    return String(id) === String(user.id) || String(id) === String(user.playerId);
  }, [user]);

  const [selectedFriendId, setSelectedFriendId] = useState(() => {
    const isSelf = (id) => {
      if (!id || !user) return false;
      return String(id) === String(user.id) || String(id) === String(user.playerId);
    };

    if (inPlaceFriend) {
      const fid = inPlaceFriend.id || inPlaceFriend.playerId;
      if (!isSelf(fid)) return fid;
    }
    if (activeOnlineMatch) {
      let oppId = activeOnlineMatch.opponentPlayerId || activeOnlineMatch.opponentId;
      if (oppId && isSelf(oppId)) {
        const otherPlayer = activeOnlineMatch.player1 === user?.username ? activeOnlineMatch.player2 : activeOnlineMatch.player1;
        oppId = otherPlayer;
      }
      if (oppId && !isSelf(oppId)) return oppId;
    }
    try {
      const userKey = user?.id ? `cc_selected_chat_opponent_${user.id}` : 'cc_selected_chat_opponent';
      const pending = JSON.parse(localStorage.getItem(userKey) || localStorage.getItem('cc_selected_chat_opponent') || 'null');
      const pId = pending?.id || pending?.playerId;
      if (pId && !isSelf(pId)) return pId;
    } catch {}
    try {
      const lastKey = user?.id ? `cc_last_selected_friend_${user.id}` : 'cc_last_selected_friend';
      const saved = localStorage.getItem(lastKey) || localStorage.getItem('cc_last_selected_friend');
      if (saved && !isSelf(saved)) return saved;
    } catch {}
    return null;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [messageSearchQuery, setMessageSearchQuery] = useState('');
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [inputVal, setInputVal] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [mobileView, setMobileView] = useState('list'); // 'list' | 'chat'

  // Add Friend Input State
  const [addFriendInput, setAddFriendInput] = useState('');
  const [addFriendLoading, setAddFriendLoading] = useState(false);
  const [addFriendFeedback, setAddFriendFeedback] = useState(null);
  const [copiedMyId, setCopiedMyId] = useState(false);

  // Active Chat Status & Messages State
  const [chatMessages, setChatMessages] = useState([]);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const chatCacheRef = useRef({});
  const activeFriendIdRef = useRef(null);
  const canonicalFriendMapRef = useRef(new Map());
  const lastAuthUserIdRef = useRef(user?.id);

  const registerCanonicalFriend = React.useCallback((friendObj) => {
    if (!friendObj) return;
    if (friendObj.id) canonicalFriendMapRef.current.set(String(friendObj.id), friendObj);
    if (friendObj.playerId) canonicalFriendMapRef.current.set(String(friendObj.playerId), friendObj);
    if (friendObj.username) canonicalFriendMapRef.current.set(String(friendObj.username).toLowerCase(), friendObj);
  }, []);

  useEffect(() => {
    if (Array.isArray(friendsList)) {
      friendsList.forEach(registerCanonicalFriend);
    }
  }, [friendsList, registerCanonicalFriend]);

  useEffect(() => {
    const handleLogout = () => {
      clearChatConversationCache();
      setChatMessages([]);
    };
    window.addEventListener('chess_cure_chat_logout', handleLogout);
    return () => {
      window.removeEventListener('chess_cure_chat_logout', handleLogout);
    };
  }, []);

  useEffect(() => {
    if (user?.id !== lastAuthUserIdRef.current) {
      clearChatConversationCache();
      lastAuthUserIdRef.current = user?.id;
    }
  }, [user?.id]);
  const [chatStatus, setChatStatus] = useState(() => {
    if (inPlaceFriend?.expiresAt) {
      const expDate = parseUtcDate(inPlaceFriend.expiresAt);
      const rem = expDate ? Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000)) : 0;
      if (rem > 0) {
        return {
          isUnlocked: true,
          timeRemainingSeconds: rem,
          expiresAt: inPlaceFriend.expiresAt,
          unlockReason: inPlaceFriend.unlockReason || 'Piece captured within 5 moves',
        };
      }
    }
    if (contextExpiresAt) {
      const expDate = parseUtcDate(contextExpiresAt);
      const rem = expDate ? Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000)) : 0;
      if (rem > 0) {
        return {
          isUnlocked: true,
          timeRemainingSeconds: rem,
          expiresAt: contextExpiresAt,
          unlockReason: contextUnlockReason || 'Piece captured within 5 moves',
        };
      }
    }
    try {
      const pending = JSON.parse(localStorage.getItem('cc_selected_chat_opponent') || 'null');
      if (pending?.expiresAt) {
        const expDate = parseUtcDate(pending.expiresAt);
        const rem = expDate ? Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000)) : 0;
        if (rem > 0) {
          return {
            isUnlocked: true,
            timeRemainingSeconds: rem,
            expiresAt: pending.expiresAt,
            unlockReason: pending.unlockReason || 'Piece captured within 5 moves',
          };
        }
      }
    } catch {}
    return {
      isUnlocked: false,
      timeRemainingSeconds: 0,
      expiresAt: null,
      unlockReason: '',
    };
  });
  const [friendPresence, setFriendPresence] = useState({
    online: false,
    lastSeen: null,
    loaded: false,
  });
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [sendError, setSendError] = useState('');
  const [callState, setCallState] = useState('idle');
  const [incomingCall, setIncomingCall] = useState(null);
  const [callError, setCallError] = useState('');
  const [remoteStream, setRemoteStream] = useState(null);
  const [callElapsedSeconds, setCallElapsedSeconds] = useState(0);

  // Premium ₹5 Payment Modal State
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('upi_gpay');
  const [paymentUpiId, setPaymentUpiId] = useState('');
  const [paymentStatusMessage, setPaymentStatusMessage] = useState('');

  const messagesEndRef = useRef(null);
  const chatPollRef = useRef(null);
  const chatSocketRef = useRef(null);
  const timerCountdownRef = useRef(null);
  const chatSyncInFlightRef = useRef(null);
  const chatStatusRequestVersionRef = useRef(0);
  const peerConnectionRef = useRef(null);
  const localStreamRef = useRef(null);
  const pendingIceRef = useRef([]);
  const activeCallIdRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const remoteStreamFallbackRef = useRef(null);
  const callConnectedAtRef = useRef(null);
  const callInitiatorRef = useRef(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);

  const sendCallSignal = (event) => {
    const socket = chatSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(event));
    return true;
  };

  const releaseCall = () => {
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    pendingIceRef.current = [];
    activeCallIdRef.current = null;
    callConnectedAtRef.current = null;
    callInitiatorRef.current = false;
    setCallElapsedSeconds(0);
    setRemoteStream(null);
    remoteStreamFallbackRef.current = null;
    setAudioPlaybackBlocked(false);
    setIncomingCall(null);
    setCallState('idle');
  };

  const createCallPeer = (callId) => {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    });
    peerConnectionRef.current = pc;
    pc.onicecandidate = (event) => {
      if (event.candidate) sendCallSignal({ type: 'call-ice', callId, candidate: event.candidate.toJSON() });
    };
    pc.ontrack = (event) => {
      let stream = event.streams?.[0];
      if (!stream) {
        if (!remoteStreamFallbackRef.current) remoteStreamFallbackRef.current = new MediaStream();
        remoteStreamFallbackRef.current.addTrack(event.track);
        stream = remoteStreamFallbackRef.current;
      }
      setRemoteStream(stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        callConnectedAtRef.current = Date.now();
        setCallElapsedSeconds(0);
        setCallState('active');
      }
      if (['failed', 'closed'].includes(pc.connectionState)) releaseCall();
    };
    return pc;
  };

  const addPendingIceCandidates = async (pc) => {
    for (const candidate of pendingIceRef.current) {
      try { await pc.addIceCandidate(candidate); } catch (error) { console.warn('Could not add call network candidate:', error); }
    }
    pendingIceRef.current = [];
  };

  const recordCallLog = async (text) => {
    if (!token || !activeFriendParam) return;
    try {
      const result = await api.sendChatMessage(token, activeFriendParam, { text });
      const message = result?.message;
      if (message) {
        setChatMessages((previous) => previous.some((item) => item.id === message.id)
          ? previous
          : [...previous, message]);
      }
    } catch (error) {
      console.warn('Could not save voice call entry in chat:', error);
    }
  };

  const getCallDurationLabel = () => {
    const seconds = callConnectedAtRef.current
      ? Math.floor((Date.now() - callConnectedAtRef.current) / 1000)
      : 0;
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };

  const startVoiceCall = async () => {
    setCallError('');
    if (!friendPresence.online) {
      setCallError('Your friend is offline. They need to open this chat to receive a call.');
      return;
    }
    if (!sendCallSignal({ type: 'ping' })) {
      setCallError('Chat connection is not ready. Please try again in a moment.');
      return;
    }
    const callId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      activeCallIdRef.current = callId;
      const pc = createCallPeer(callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      callInitiatorRef.current = true;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (!sendCallSignal({ type: 'call-offer', callId, description: pc.localDescription.toJSON() })) {
        throw new Error('Chat connection closed before the call started.');
      }
      setCallState('outgoing');
      void recordCallLog('📞 Voice call started');
    } catch (error) {
      releaseCall();
      setCallError(error?.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow microphone access in your browser to call.'
        : (error?.message || 'Could not start the voice call.'));
    }
  };

  const acceptVoiceCall = async () => {
    if (!incomingCall) return;
    const call = incomingCall;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      activeCallIdRef.current = call.callId;
      const pc = createCallPeer(call.callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      await pc.setRemoteDescription(call.description);
      await addPendingIceCandidates(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendCallSignal({ type: 'call-answer', callId: call.callId, description: pc.localDescription.toJSON() });
      callInitiatorRef.current = false;
      setCallState('connecting');
      setIncomingCall(null);
      void recordCallLog('📞 Voice call answered');
    } catch (error) {
      sendCallSignal({ type: 'call-reject', callId: call.callId });
      releaseCall();
      setCallError(error?.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow microphone access to accept the call.'
        : (error?.message || 'Could not accept the call.'));
    }
  };

  const rejectVoiceCall = () => {
    if (incomingCall) sendCallSignal({ type: 'call-reject', callId: incomingCall.callId });
    releaseCall();
  };

  const endVoiceCall = () => {
    if (activeCallIdRef.current) sendCallSignal({ type: 'call-end', callId: activeCallIdRef.current });
    if (callInitiatorRef.current) void recordCallLog(`📞 Voice call ended · ${getCallDurationLabel()}`);
    releaseCall();
  };

  // If embedded in-place friend or active online match is passed, synchronize selection
  useEffect(() => {
    if (inPlaceFriend) {
      const fid = inPlaceFriend.id || inPlaceFriend.playerId;
      if (fid && !isSelfId(fid)) {
        setSelectedFriendId(fid);
        setMobileView('chat');
        return;
      }
    }

    if (activeOnlineMatch) {
      let oppId = activeOnlineMatch.opponentPlayerId || activeOnlineMatch.opponentId;
      if (oppId && isSelfId(oppId)) {
        const otherPlayer = activeOnlineMatch.player1 === user?.username ? activeOnlineMatch.player2 : activeOnlineMatch.player1;
        const matched = friendsList.find((f) => f.username === otherPlayer || f.name === otherPlayer);
        oppId = matched?.id || matched?.playerId || otherPlayer;
      }
      if (oppId && !isSelfId(oppId)) {
        setSelectedFriendId(oppId);
        setMobileView('chat');
        return;
      }
    }
  }, [inPlaceFriend, activeOnlineMatch, isSelfId, user, friendsList]);

  // Initial selection of friend
  useEffect(() => {
    if (inPlaceFriend) return;

    let pending = null;
    try {
      const scopedKey = user?.id ? `cc_selected_chat_opponent_${user.id}` : 'cc_selected_chat_opponent';
      pending = JSON.parse(localStorage.getItem(scopedKey) || localStorage.getItem('cc_selected_chat_opponent') || 'null');
    } catch {}
    const isPendingActive = pending && pending.expiresAt && parseUtcDate(pending.expiresAt).getTime() > Date.now();
    const pendingId = pending?.id || pending?.playerId;
    const isValidPending = pendingId && !isSelfId(pendingId);

    // Prioritize active 5-minute online unlocked opponent!
    if (isPendingActive && isValidPending) {
      setSelectedFriendId(pendingId);
      try {
        const lastKey = user?.id ? `cc_last_selected_friend_${user.id}` : 'cc_last_selected_friend';
        localStorage.setItem(lastKey, pendingId);
      } catch {}
      setMobileView('chat');
      return;
    }

    if (!friendsList.length) {
      return;
    }

    if (isSelfId(selectedFriendId)) {
      const validFriend = friendsList.find((f) => !isSelfId(f.id) && !isSelfId(f.playerId));
      if (validFriend) {
        const fid = validFriend.id || validFriend.playerId;
        setSelectedFriendId(fid);
        try {
          const lastKey = user?.id ? `cc_last_selected_friend_${user.id}` : 'cc_last_selected_friend';
          localStorage.setItem(lastKey, fid);
        } catch {}
      }
      return;
    }

    if (selectedFriendId && friendsList.some((friend) =>
      (friend.id === selectedFriendId || friend.playerId === selectedFriendId) && !isSelfId(selectedFriendId)
    )) return;

    const preferredFriend = friendsList.find((friend) =>
      isValidPending && [friend.id, friend.playerId].some((id) => String(id) === String(pendingId)) && !isSelfId(friend.id)
    );

    if (preferredFriend) {
      const fid = preferredFriend.id || preferredFriend.playerId;
      setSelectedFriendId(fid);
      try {
        const lastKey = user?.id ? `cc_last_selected_friend_${user.id}` : 'cc_last_selected_friend';
        localStorage.setItem(lastKey, fid);
      } catch {}
      setMobileView('chat');
    } else {
      const validFirst = friendsList.find((f) => !isSelfId(f.id) && !isSelfId(f.playerId));
      if (validFirst && (!selectedFriendId || isSelfId(selectedFriendId))) {
        const fid = validFirst.id || validFirst.playerId;
        setSelectedFriendId(fid);
        try {
          const lastKey = user?.id ? `cc_last_selected_friend_${user.id}` : 'cc_last_selected_friend';
          localStorage.setItem(lastKey, fid);
        } catch {}
      }
    }
  }, [friendsList, selectedFriendId, inPlaceFriend, isSelfId, user?.id, user?.playerId]);

  // Resolve active friend with canonical matching
  const pendingOpponent = (() => {
    try {
      const scopedKey = user?.id ? `cc_selected_chat_opponent_${user.id}` : 'cc_selected_chat_opponent';
      const p = JSON.parse(localStorage.getItem(scopedKey) || localStorage.getItem('cc_selected_chat_opponent') || 'null');
      if (p) {
        const pId = p.id || p.playerId;
        if (pId && isSelfId(pId)) return null;
        if (p.name && user && p.name === user.username) return null;
        if (p.id === selectedFriendId || p.playerId === selectedFriendId) return p;
      }
    } catch {}
    return null;
  })();

  const activeMatchOpponent = React.useMemo(() => {
    if (!activeOnlineMatch) return null;
    let oppId = activeOnlineMatch.opponentId || activeOnlineMatch.opponentPlayerId;
    let oppName = activeOnlineMatch.opponentName;
    if (user && (oppId === user.id || oppId === user.playerId || oppName === user.username)) {
      const otherName = activeOnlineMatch.player1 === user.username ? activeOnlineMatch.player2 : activeOnlineMatch.player1;
      if (otherName && otherName !== user.username) {
        oppName = otherName;
        const matched = friendsList.find((f) => f.username === otherName || f.name === otherName);
        oppId = matched?.id || matched?.playerId || otherName;
      } else {
        return null;
      }
    }
    return {
      id: oppId,
      playerId: oppId,
      name: oppName,
      username: oppName,
      mode: 'online',
    };
  }, [activeOnlineMatch, user, friendsList]);

  const canonicalOpponent = React.useMemo(() => {
    const target = inPlaceFriend || activeMatchOpponent || pendingOpponent;
    if (!target) return null;
    const found = friendsList.find(
      (f) => (target.id && (f.id === target.id || f.playerId === target.id)) ||
             (target.playerId && (f.playerId === target.playerId || f.id === target.playerId)) ||
             (target.username && (f.username === target.username || f.name === target.username)) ||
             (target.name && (f.name === target.name || f.username === target.name))
    );
    if (found) {
      return { ...target, ...found, id: found.id, playerId: found.playerId };
    }
    const resolved = canonicalFriendMapRef.current.get(String(target.id)) ||
                     canonicalFriendMapRef.current.get(String(target.playerId)) ||
                     canonicalFriendMapRef.current.get(String(target.username || '').toLowerCase());
    if (resolved) {
      return { ...target, ...resolved, id: resolved.id, playerId: resolved.playerId || target.playerId };
    }
    return target;
  }, [inPlaceFriend, activeMatchOpponent, pendingOpponent, friendsList]);

  const selectedFriendFromList = React.useMemo(() => {
    if (!selectedFriendId || isSelfId(selectedFriendId)) return null;
    const found = friendsList.find(
      (f) => f.id === selectedFriendId || f.playerId === selectedFriendId
    );
    if (found) return found;
    const resolved = canonicalFriendMapRef.current.get(String(selectedFriendId));
    if (resolved) return resolved;
    return null;
  }, [selectedFriendId, friendsList, isSelfId]);

  const activeFriend = selectedFriendFromList || canonicalOpponent || (selectedFriendId && !isSelfId(selectedFriendId) ? {
    id: selectedFriendId,
    playerId: selectedFriendId,
    name: 'Friend',
    username: 'Friend',
  } : friendsList.find((f) => !isSelfId(f.id) && !isSelfId(f.playerId)) || null);

  const activeFriendParam = activeFriend?.id || activeFriend?.playerId;

  const activeFriendIdentifiers = React.useMemo(() => {
    const ids = new Set();
    if (activeFriend?.id) ids.add(String(activeFriend.id));
    if (activeFriend?.playerId) ids.add(String(activeFriend.playerId));
    if (selectedFriendId && !isSelfId(selectedFriendId)) ids.add(String(selectedFriendId));
    if (activeOnlineMatch?.opponentId && !isSelfId(activeOnlineMatch.opponentId)) ids.add(String(activeOnlineMatch.opponentId));
    if (activeOnlineMatch?.opponentPlayerId && !isSelfId(activeOnlineMatch.opponentPlayerId)) ids.add(String(activeOnlineMatch.opponentPlayerId));
    if (activeFriendParam && !isSelfId(activeFriendParam)) ids.add(String(activeFriendParam));

    const resolved = canonicalFriendMapRef.current.get(String(activeFriendParam)) ||
                     (activeFriend?.id ? canonicalFriendMapRef.current.get(String(activeFriend.id)) : null) ||
                     (activeFriend?.playerId ? canonicalFriendMapRef.current.get(String(activeFriend.playerId)) : null);
    if (resolved?.id && !isSelfId(resolved.id)) ids.add(String(resolved.id));
    if (resolved?.playerId && !isSelfId(resolved.playerId)) ids.add(String(resolved.playerId));

    return ids;
  }, [activeFriend, selectedFriendId, activeOnlineMatch, activeFriendParam, isSelfId]);

  const canMessageActiveFriend = Boolean(chatStatus.isFriend || chatStatus.isUnlocked || chatStatus.canChat || contextUnlocked);
  const isHintSelected = QUICK_PROMPTS.some(
    (p) => p.trim() === inputVal.trim() || (inputVal.trim() && p.includes(inputVal.trim()))
  );
  const canSendMessage = Boolean(canMessageActiveFriend || isHintSelected || embedded || activeOnlineMatch);

  useEffect(() => {
    let isMounted = true;
    let interval = null;

    const refreshPresence = async () => {
      if (!activeFriendParam || !token || isSelfId(activeFriendParam)) return;
      try {
        const result = await api.getFriendPresence(token, activeFriendParam);
        if (isMounted && result?.success) {
          setFriendPresence({
            online: Boolean(result.online),
            lastSeen: result.lastSeen || null,
            loaded: true,
          });
        }
      } catch {
        if (isMounted) setFriendPresence((previous) => ({ ...previous, loaded: true }));
      }
    };

    setFriendPresence({ online: false, lastSeen: null, loaded: false });
    refreshPresence();
    interval = setInterval(refreshPresence, 10000);
    window.addEventListener('focus', refreshPresence);
    return () => {
      isMounted = false;
      if (interval) clearInterval(interval);
      window.removeEventListener('focus', refreshPresence);
    };
  }, [activeFriendParam, token]);

  // Reconcile optimistic, server-confirmed, and incoming WebSocket messages
  const handleIncomingOrAckMessage = React.useCallback((incoming) => {
    if (!incoming) return;
    const cid = incoming.clientMessageId || incoming.client_message_id;
    const sId = incoming.id;

    setChatMessages((prev) => {
      // 1. Look for matching optimistic message by clientMessageId
      if (cid) {
        const cIdx = prev.findIndex((m) => (m.clientMessageId && m.clientMessageId === cid) || m.id === cid);
        if (cIdx !== -1) {
          const updated = [...prev];
          const isServerId = sId && !String(sId).startsWith('c_');
          updated[cIdx] = {
            ...prev[cIdx],
            ...incoming,
            id: isServerId ? sId : prev[cIdx].id,
            status: isServerId ? 'sent' : (incoming.status || 'sent'),
          };
          return updated;
        }
      }

      // 2. Look for matching message by server id
      if (sId && !String(sId).startsWith('c_')) {
        const sIdx = prev.findIndex((m) => m.id === sId);
        if (sIdx !== -1) {
          const updated = [...prev];
          updated[sIdx] = {
            ...prev[sIdx],
            ...incoming,
            status: 'sent',
          };
          return updated;
        }
      }

      // 3. Otherwise, check if message belongs to current conversation
      const isMyMessage = incoming.senderId === user?.id;
      const otherPartyId = isMyMessage ? incoming.receiverId : incoming.senderId;
      const belongsToActiveChat = (
        activeFriendIdentifiers.has(String(otherPartyId)) ||
        (activeFriendIdRef.current && String(otherPartyId) === String(activeFriendIdRef.current))
      );
      if (!belongsToActiveChat) return prev;

      return mergeMessages(prev, [{ ...incoming, status: 'sent' }]);
    });
  }, [user?.id, activeFriendIdentifiers]);

  // Load older messages for pagination
  const loadOlderMessages = async () => {
    if (!activeFriendParam || !token || isLoadingOlder || !hasMoreOlder || chatMessages.length === 0) return;
    setIsLoadingOlder(true);
    try {
      const oldestServerMsg = chatMessages.find((m) => m.id && !String(m.id).startsWith('c_')) || chatMessages[0];
      const beforeParam = oldestServerMsg?.createdAt || oldestServerMsg?.id;
      const res = await api.getChatMessages(token, activeFriendParam, { limit: 50, before: beforeParam });
      if (res && res.success && Array.isArray(res.messages)) {
        if (res.friend) registerCanonicalFriend(res.friend);
        const serverMsgs = res.messages.map((m) => ({ ...m, status: 'sent' }));
        setChatMessages((prev) => {
          const merged = mergeMessages(prev, serverMsgs);
          const canonicalId = res.friend?.id || canonicalFriendMapRef.current.get(String(activeFriendParam))?.id || activeFriendParam;
          const cacheKey = getConversationCacheKey(user?.id, canonicalId);
          if (cacheKey) {
            conversationCache.set(cacheKey, {
              messages: merged,
              hasMore: Boolean(res.hasMore),
            });
          }
          return merged;
        });
        setHasMoreOlder(Boolean(res.hasMore));
      }
    } catch (err) {
      console.warn('Failed to load older messages:', err);
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // Sync status and messages for active friend in a single unified API call
  const syncActiveChat = async () => {
    if (!activeFriendParam || !token || chatSyncInFlightRef.current === activeFriendParam) return;
    if (isSelfId(activeFriendParam)) return;
    chatSyncInFlightRef.current = activeFriendParam;
    const requestedParam = activeFriendParam;

    try {
      const msgRes = await api.getChatMessages(token, activeFriendParam, { limit: 50 }).catch(() => null);

      const friendResId = msgRes?.friend?.id;
      const friendResPlayerId = msgRes?.friend?.playerId;
      const isSameFriend = (
        activeFriendIdRef.current === requestedParam ||
        activeFriendIdentifiers.has(String(requestedParam)) ||
        (friendResId && activeFriendIdentifiers.has(String(friendResId))) ||
        (friendResPlayerId && activeFriendIdentifiers.has(String(friendResPlayerId)))
      );

      if (!isSameFriend) return;

      if (msgRes && msgRes.success) {
        if (msgRes.friend) {
          registerCanonicalFriend(msgRes.friend);
        }

        const nextUnlocked = Boolean(msgRes.isUnlocked);
        const expiresAt = msgRes.expiresAt;
        const expDate = parseUtcDate(expiresAt);
        const diffSeconds = expDate ? Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000)) : (msgRes.timeRemainingSeconds || 0);

        setChatStatus((prev) => {
          const globalExpDate = parseUtcDate(contextExpiresAt);
          const globalHasActiveTime = contextUnlocked && globalExpDate && globalExpDate.getTime() > Date.now();
          const prevExpDate = parseUtcDate(prev.expiresAt);
          const localHasActiveTime = prev.isUnlocked && prevExpDate && prevExpDate.getTime() > Date.now();
          if ((globalHasActiveTime || localHasActiveTime) && !nextUnlocked) {
            return {
              ...prev,
              isFriend: Boolean(msgRes.isFriend ?? prev.isFriend),
              canChat: Boolean(msgRes.canChat ?? prev.canChat),
              canRead: Boolean(msgRes.canRead ?? true),
              isUnlocked: true,
              expiresAt: globalHasActiveTime ? contextExpiresAt : prev.expiresAt,
            };
          }
          const isSameSession = prev.isUnlocked && nextUnlocked && prev.expiresAt === expiresAt;
          return {
            isFriend: Boolean(msgRes.isFriend ?? prev.isFriend),
            canChat: Boolean(msgRes.canChat ?? prev.canChat),
            canRead: Boolean(msgRes.canRead ?? true),
            isUnlocked: nextUnlocked || localHasActiveTime || globalHasActiveTime,
            timeRemainingSeconds: isSameSession ? prev.timeRemainingSeconds : diffSeconds,
            expiresAt: expiresAt || (globalHasActiveTime ? contextExpiresAt : prev.expiresAt),
            unlockReason: msgRes.unlockReason || prev.unlockReason,
          };
        });

        if (Array.isArray(msgRes.messages)) {
          setIsLoadingChat(false);
          const serverMsgs = msgRes.messages.map((m) => ({ ...m, status: 'sent' }));
          setChatMessages((prev) => {
            const merged = mergeMessages(prev, serverMsgs);
            const canonicalId = msgRes.friend?.id || canonicalFriendMapRef.current.get(String(requestedParam))?.id || requestedParam;
            const cacheKey = getConversationCacheKey(user?.id, canonicalId);
            if (cacheKey) {
              conversationCache.set(cacheKey, {
                messages: merged,
                hasMore: Boolean(msgRes.hasMore),
              });
            }
            return merged;
          });
          setHasMoreOlder(Boolean(msgRes.hasMore));
        }
      }
    } catch (e) {
      console.warn('Chat sync error:', e);
    } finally {
      setIsLoadingChat(false);
      if (chatSyncInFlightRef.current === requestedParam) {
        chatSyncInFlightRef.current = null;
      }
    }
  };

  // Poll status & messages when active friend changes
  useEffect(() => {
    chatStatusRequestVersionRef.current += 1;
    activeFriendIdRef.current = activeFriendParam;
    setInputVal('');
    setSendError('');

    // Clear stale messages or show cached immediately
    if (activeFriendParam && !isSelfId(activeFriendParam)) {
      const canonicalId = canonicalFriendMapRef.current.get(String(activeFriendParam))?.id || activeFriendParam;
      const cacheKey = getConversationCacheKey(user?.id, canonicalId) || getConversationCacheKey(user?.id, activeFriendParam);
      const cached = cacheKey ? conversationCache.get(cacheKey) : null;
      if (cached && Array.isArray(cached.messages) && cached.messages.length > 0) {
        setChatMessages(cached.messages);
        setHasMoreOlder(Boolean(cached.hasMore));
        setIsLoadingChat(false);
      } else {
        setChatMessages((prev) => {
          if (prev && prev.length > 0) {
            const belongs = prev.some((m) =>
              activeFriendIdentifiers.has(String(m.senderId || m.sender_id)) ||
              activeFriendIdentifiers.has(String(m.receiverId || m.receiver_id))
            );
            if (belongs) return prev;
          }
          return [];
        });
        setHasMoreOlder(false);
        setIsLoadingChat(true);
      }
    } else {
      setChatMessages([]);
      setHasMoreOlder(false);
      setIsLoadingChat(false);
    }

    // If global context is active from game unlock, preserve it across friend changes!
    const globalExpDate = parseUtcDate(contextExpiresAt);
    if (contextUnlocked && globalExpDate && globalExpDate.getTime() > Date.now()) {
      const remaining = Math.max(0, Math.floor((globalExpDate.getTime() - Date.now()) / 1000));
      setChatStatus({
        isUnlocked: true,
        timeRemainingSeconds: remaining,
        expiresAt: contextExpiresAt,
        unlockReason: contextUnlockReason || 'Opponent piece captured within 5 moves',
      });
    } else {
      // Check localStorage for immediate unlock session
      try {
        const scopedKey = user?.id ? `cc_selected_chat_opponent_${user.id}` : 'cc_selected_chat_opponent';
        const pending = JSON.parse(localStorage.getItem(scopedKey) || localStorage.getItem('cc_selected_chat_opponent') || 'null');
        if (pending && (pending.id === activeFriendParam || pending.playerId === activeFriendParam) && pending.expiresAt) {
          const pendingExpDate = parseUtcDate(pending.expiresAt);
          const remaining = pendingExpDate ? Math.max(0, Math.floor((pendingExpDate.getTime() - Date.now()) / 1000)) : 0;
          if (remaining > 0) {
            setChatStatus({
              isUnlocked: true,
              timeRemainingSeconds: remaining,
              expiresAt: pending.expiresAt,
              unlockReason: pending.unlockReason || 'Opponent piece captured within 5 moves',
            });
          }
        }
      } catch {}
    }

    if (!activeFriendParam || isSelfId(activeFriendParam)) return;
    syncActiveChat();

    if (chatPollRef.current) clearInterval(chatPollRef.current);
    chatPollRef.current = setInterval(() => {
      // Only poll when WebSocket is not actively open
      if (chatSocketRef.current?.readyState !== WebSocket.OPEN) {
        syncActiveChat();
      }
    }, 12000);

    return () => {
      if (chatPollRef.current) clearInterval(chatPollRef.current);
    };
  }, [activeFriendParam, token, isSelfId]);

  // Stream new messages directly from the backend. HTTP polling above remains
  // as a recovery path while a socket reconnects or the proxy is unavailable.
  useEffect(() => {
    if (!activeFriendParam || !token || !user?.id || isSelfId(activeFriendParam)) return;

    let stopped = false;
    let reconnectTimer = null;
    let heartbeatTimer = null;
    let reconnectAttempts = 0;
    let socket = null;

    const connect = () => {
      if (stopped) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/api/chat/ws/${encodeURIComponent(activeFriendParam)}?token=${encodeURIComponent(token)}`;
      socket = new WebSocket(url);
      chatSocketRef.current = socket;

      socket.onopen = () => {
        if (stopped) {
          try {
            socket.close(1000, 'Unmounted');
          } catch (e) {}
          return;
        }
        reconnectAttempts = 0;
        try {
          socket.send(JSON.stringify({ token }));
        } catch (e) {}
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === 'call-offer') {
            if (activeCallIdRef.current) {
              sendCallSignal({ type: 'call-reject', callId: payload.callId });
              return;
            }
            activeCallIdRef.current = payload.callId;
            pendingIceRef.current = [];
            setIncomingCall(payload);
            setCallError('');
            setCallState('incoming');
            return;
          }
          if (payload?.type === 'call-ice' && payload.callId === activeCallIdRef.current && payload.candidate) {
            if (peerConnectionRef.current?.remoteDescription) {
              peerConnectionRef.current.addIceCandidate(payload.candidate).catch((error) => console.warn('Could not add call network candidate:', error));
            } else {
              pendingIceRef.current.push(payload.candidate);
            }
            return;
          }
          if (payload?.type === 'call-answer' && payload.callId === activeCallIdRef.current && peerConnectionRef.current) {
            peerConnectionRef.current.setRemoteDescription(payload.description)
              .then(() => addPendingIceCandidates(peerConnectionRef.current))
              .catch((error) => { setCallError(error.message || 'Could not connect the call.'); releaseCall(); });
            return;
          }
          if (['call-reject', 'call-end'].includes(payload?.type) && payload.callId === activeCallIdRef.current) {
            if (callInitiatorRef.current) {
              const entry = payload.type === 'call-reject'
                ? '📞 Voice call declined'
                : `📞 Voice call ended · ${getCallDurationLabel()}`;
              void recordCallLog(entry);
            }
            releaseCall();
            setCallError(payload.type === 'call-reject' ? 'The call was declined.' : 'The other person ended the call.');
            return;
          }
          if (payload?.type === 'ack') {
            const ackMsg = payload.message || {
              clientMessageId: payload.clientMessageId,
              status: 'sent',
            };
            handleIncomingOrAckMessage(ackMsg);
            return;
          }
          const message = payload?.message;
          if (payload?.type !== 'message' || !message) return;
          if (![message.senderId, message.receiverId].includes(user?.id)) return;
          const otherPartyId = message.senderId === user?.id ? message.receiverId : message.senderId;
          const isForActiveFriend = (
            activeFriendIdentifiers.has(String(otherPartyId)) ||
            (activeFriendIdRef.current && String(otherPartyId) === String(activeFriendIdRef.current))
          );
          if (!isForActiveFriend) return;

          handleIncomingOrAckMessage(message);
        } catch (error) {
          console.warn('Could not process incoming chat message:', error);
        }
      };

      socket.onclose = (event) => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (stopped || event.code === 1000 || event.code === 1001) return;
        reconnectAttempts++;
        if (reconnectAttempts <= 5) {
          reconnectTimer = setTimeout(connect, Math.min(1500 * reconnectAttempts, 5000));
        }
      };
      socket.onerror = (err) => {
        if (stopped) return;
        console.warn('Chat WS error:', err);
      };
    };

    connect();
    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (activeCallIdRef.current && socket?.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: 'call-end', callId: activeCallIdRef.current }));
        } catch (e) {}
      }
      if (socket) {
        socket.onclose = null;
        socket.onerror = null;
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.close(1000, 'Unmounting');
          } catch (e) {}
        } else if (socket.readyState === WebSocket.CONNECTING) {
          socket.onopen = () => {
            try {
              socket.close(1000, 'Unmounting');
            } catch (e) {}
          };
        }
      }
      if (chatSocketRef.current === socket) chatSocketRef.current = null;
    };
  }, [activeFriendParam, token, user?.id]);

  useEffect(() => {
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
    if (remoteStream && remoteAudioRef.current) {
      remoteAudioRef.current.play()
        .then(() => setAudioPlaybackBlocked(false))
        .catch(() => setAudioPlaybackBlocked(true));
    }
  }, [remoteStream]);

  useEffect(() => {
    if (callState !== 'active' || !callConnectedAtRef.current) return undefined;
    const updateDuration = () => setCallElapsedSeconds(Math.floor((Date.now() - callConnectedAtRef.current) / 1000));
    updateDuration();
    const interval = setInterval(updateDuration, 1000);
    return () => clearInterval(interval);
  }, [callState]);

  useEffect(() => {
    if (callState !== 'outgoing') return undefined;
    const timeout = setTimeout(() => {
      if (activeCallIdRef.current) sendCallSignal({ type: 'call-end', callId: activeCallIdRef.current });
      if (callInitiatorRef.current) void recordCallLog('📞 Voice call · no answer');
      releaseCall();
      setCallError('No answer. You can try calling again.');
    }, 30000);
    return () => clearTimeout(timeout);
  }, [callState]);

  useEffect(() => () => releaseCall(), [activeFriendParam]);

  // Track if countdown was actively running (>0) so we only switch on genuine 5-minute expiry
  const hadActiveCountdownRef = useRef(false);

  // Single monotonic 1-second countdown timer based strictly on expiresAt
  useEffect(() => {
    if (chatStatus.isUnlocked && chatStatus.expiresAt) {
      if (timerCountdownRef.current) clearInterval(timerCountdownRef.current);

      const tick = () => {
        if (!chatStatus.expiresAt) return;
        const expDate = parseUtcDate(chatStatus.expiresAt);
        const expTime = expDate ? expDate.getTime() : null;
        if (!expTime || isNaN(expTime)) return;

        const now = Date.now();
        const diff = Math.max(0, Math.floor((expTime - now) / 1000));

        if (diff > 0) {
          hadActiveCountdownRef.current = true;
          setChatStatus((prev) => (prev.timeRemainingSeconds === diff ? prev : { ...prev, timeRemainingSeconds: diff }));
        } else {
          // Timer reached 0!
          if (timerCountdownRef.current) clearInterval(timerCountdownRef.current);
          setChatStatus((prev) => ({
            ...prev,
            isUnlocked: false,
            timeRemainingSeconds: 0,
          }));

          // ONLY switch back to chessboard if it was actively running down the 5-minute countdown!
          if (hadActiveCountdownRef.current) {
            hadActiveCountdownRef.current = false;
            try { localStorage.removeItem('cc_selected_chat_opponent'); } catch {}
            try { localStorage.removeItem('cc_chat_expires_at'); } catch {}
            if (embedded && onCloseInPlace) {
              onCloseInPlace();
            } else if (!embedded && onNavigate) {
              onNavigate('play');
            }
          }
        }
      };

      tick();
      timerCountdownRef.current = setInterval(tick, 1000);
    } else {
      if (timerCountdownRef.current) clearInterval(timerCountdownRef.current);
    }

    return () => {
      if (timerCountdownRef.current) clearInterval(timerCountdownRef.current);
    };
  }, [chatStatus.isUnlocked, chatStatus.expiresAt]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, isSendingMessage]);

  const formatTime = (secs) => {
    const s = Math.max(0, secs || 0);
    const m = Math.floor(s / 60);
    const remaining = s % 60;
    return `${m.toString().padStart(2, '0')}:${remaining.toString().padStart(2, '0')}`;
  };

  // Add friend handler
  const handleAddFriend = async (e) => {
    e?.preventDefault();
    setAddFriendFeedback(null);
    const idClean = addFriendInput.trim();

    if (!idClean) {
      setAddFriendFeedback({ type: 'error', message: "Please enter a friend's 6-digit Game ID." });
      return;
    }

    if (idClean === user?.playerId) {
      setAddFriendFeedback({ type: 'error', message: 'You cannot send a friend request to yourself.' });
      return;
    }

    setAddFriendLoading(true);
    try {
      const res = await sendFriendRequest(idClean);
      if (res?.success) {
        setAddFriendFeedback({
          type: 'success',
          message: res.message || `Friend request sent to #${idClean}!`,
        });
        setAddFriendInput('');
        await fetchFriendsAndNotifications();
      } else {
        setAddFriendFeedback({ type: 'error', message: res?.message || 'Failed to send friend request.' });
      }
    } catch (err) {
      setAddFriendFeedback({ type: 'error', message: err.message || 'Error sending friend request.' });
    } finally {
      setAddFriendLoading(false);
    }
  };

  // Respond friend request
  const handleRespondRequest = async (requestId, action) => {
    try {
      await respondFriendRequest(requestId, action);
      await fetchFriendsAndNotifications();
      if (action === 'accept') {
        try {
          confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
        } catch (e) {}
      }
    } catch (err) {
      alert(err.message || `Failed to ${action} friend request.`);
    }
  };

  // Send message with instant optimistic UI update
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if (!inputVal.trim() || !activeFriend || !token) return;
    const isHintMessage = QUICK_PROMPTS.some(
      (p) => p.trim() === inputVal.trim() || inputVal.trim().includes(p.replace(/^[^\s]+\s/, ''))
    );
    if (!canMessageActiveFriend && !isHintMessage && !embedded && !activeOnlineMatch) {
      setSendError('Accept this player as a friend before sending messages.');
      return;
    }

    const textToSend = inputVal.trim();
    setInputVal('');
    setSendError('');

    const friendParam = activeFriend.id || activeFriend.playerId;
    const tempId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const canonicalReceiverId = canonicalFriendMapRef.current.get(String(friendParam))?.id ||
      (activeFriend?.id && String(activeFriend.id).length === 36 ? activeFriend.id : friendParam);

    const optimisticMsg = {
      id: tempId,
      clientMessageId: tempId,
      senderId: user?.id,
      receiverId: canonicalReceiverId,
      senderUsername: user?.username || 'You',
      text: textToSend,
      message: textToSend,
      createdAt: new Date().toISOString(),
      timestamp: new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date()),
      status: 'pending',
    };

    // 1. Instant optimistic update: display immediately
    setChatMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 10);

    // 2. Try WebSocket delivery first (lowest latency, real-time)
    const socket = chatSocketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({
          type: 'message',
          text: textToSend,
          clientMessageId: tempId,
        }));
        return;
      } catch (wsErr) {
        console.warn('Socket send failed, falling back to HTTP:', wsErr);
      }
    }

    // 3. Fallback: send via HTTP API
    try {
      const res = await api.sendChatMessage(token, friendParam, {
        text: textToSend,
        client_message_id: tempId,
      });
      if (res?.success && res.message) {
        handleIncomingOrAckMessage({ ...res.message, clientMessageId: tempId });
      }
    } catch (err) {
      setChatMessages((prev) =>
        prev.map((m) =>
          (m.clientMessageId === tempId || m.id === tempId)
            ? { ...m, status: 'failed', errorMsg: err.message || 'Failed to send' }
            : m
        )
      );
    }
  };

  // Retry sending a previously failed message
  const retrySendMessage = async (failedMsg) => {
    if (!failedMsg || !activeFriend || !token) return;
    const textToSend = failedMsg.text || failedMsg.message;
    const tempId = failedMsg.clientMessageId || failedMsg.id;

    // Reset status to pending
    setChatMessages((prev) =>
      prev.map((m) =>
        (m.clientMessageId === tempId || m.id === tempId)
          ? { ...m, status: 'pending', errorMsg: null }
          : m
      )
    );

    const friendParam = activeFriend.id || activeFriend.playerId;
    const socket = chatSocketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({
          type: 'message',
          text: textToSend,
          clientMessageId: tempId,
        }));
        return;
      } catch (wsErr) {
        console.warn('Retry socket send failed, using HTTP:', wsErr);
      }
    }

    try {
      const res = await api.sendChatMessage(token, friendParam, {
        text: textToSend,
        client_message_id: tempId,
      });
      if (res?.success && res.message) {
        handleIncomingOrAckMessage({ ...res.message, clientMessageId: tempId });
      }
    } catch (err) {
      setChatMessages((prev) =>
        prev.map((m) =>
          (m.clientMessageId === tempId || m.id === tempId)
            ? { ...m, status: 'failed', errorMsg: err.message || 'Failed to send' }
            : m
        )
      );
    }
  };

  // Challenge friend to online chess match
  const handleChallengeFriend = async () => {
    if (!activeFriend) return;
    try {
      const friendId = activeFriend.playerId || activeFriend.id;
      const res = await sendMatchChallenge(friendId);
      if (res?.success && res.gameId) {
        setActiveOnlineMatch({
          gameId: res.gameId,
          player1: user?.username || 'You',
          player2: activeFriend.username || activeFriend.name,
          playerColor: 'w',
          opponentName: activeFriend.username || activeFriend.name,
          opponentPlayerId: activeFriend.playerId,
        });
        if (onNavigate) onNavigate('play');
      }
    } catch (e) {
      alert(e.message || 'Failed to challenge friend.');
    }
  };

  // Copy own player ID
  const handleCopyMyId = () => {
    if (user?.playerId) {
      navigator.clipboard.writeText(user.playerId);
      setCopiedMyId(true);
      setTimeout(() => setCopiedMyId(false), 2000);
    }
  };

  // Filter messages by search query
  const visibleMessages = React.useMemo(() => {
    return chatMessages.filter((msg) => {
      if (!messageSearchQuery.trim()) return true;
      const query = messageSearchQuery.toLowerCase();
      const text = (msg.text || msg.message || '').toLowerCase();
      return text.includes(query);
    });
  }, [chatMessages, messageSearchQuery]);

  // Group messages with dynamic date separators
  const groupedItems = React.useMemo(() => {
    return groupMessagesWithSeparators(visibleMessages);
  }, [visibleMessages]);

  // Filter friends list (includes active unlocked online opponent if any)
  const displayFriendsList = React.useMemo(() => {
    const list = [...friendsList];
    if (pendingOpponent && !list.some((f) => f.id === pendingOpponent.id || f.playerId === pendingOpponent.playerId)) {
      list.unshift(pendingOpponent);
    }
    return list;
  }, [friendsList, pendingOpponent]);

  const filteredFriends = displayFriendsList.filter((f) => {
    const nameMatch = (f.username || f.name || '').toLowerCase().includes(searchQuery.toLowerCase());
    const idMatch = (f.playerId || '').includes(searchQuery);
    return nameMatch || idMatch;
  });

  const pendingRequests = friendNotifications.filter(
    (n) => n.type === 'friend_request' && n.status === 'pending'
  );

  // CONVERSATION BODY (WhatsApp Style)
  const renderConversation = () => (
    <div className="flex-1 flex flex-col h-full bg-[#0b141a] text-[#e9edef] relative overflow-hidden">
      {/* WhatsApp Header */}
      <div className="px-4 py-3 bg-[#202c33] border-b border-[#2a3942] flex items-center justify-between gap-3 shadow-md z-10">
        <div className="flex items-center gap-3 min-w-0">
          {(!embedded && mobileView === 'chat') && (
            <button
              onClick={() => setMobileView('list')}
              className="md:hidden p-1.5 rounded-full hover:bg-[#374248] text-[#aebac1] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          {(!embedded && activeOnlineMatch && onNavigate) && (
            <button
              onClick={() => onNavigate('play')}
              className="px-2.5 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Return to chessboard"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
              <span>Return to Board</span>
            </button>
          )}

          {embedded && onCloseInPlace && (
            <button
              onClick={onCloseInPlace}
              className="px-2.5 py-1 rounded-xl bg-[#2a3942] hover:bg-[#374248] text-[#aebac1] hover:text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
              title="Return to chessboard"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
              <span>Return to Board</span>
            </button>
          )}

          {/* Profile Picture */}
          <div className="relative shrink-0">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-black flex items-center justify-center font-black text-sm shadow-md overflow-hidden ring-2 ring-amber-500/50">
              {(activeFriend?.profilePicture || activeFriend?.profile_picture || activeFriend?.avatar) ? (
                <img src={activeFriend.profilePicture || activeFriend.profile_picture || activeFriend.avatar} alt="" className="w-full h-full object-cover" />
              ) : (activeFriend?.username || activeFriend?.name || 'F')[0].toUpperCase()}
            </div>
            <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#202c33] ${friendPresence.online ? 'bg-emerald-400' : 'bg-slate-500'}`} />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[#e9edef] truncate">
                {activeFriend?.username || activeFriend?.name || 'Friend'}
              </h3>
              <span className="text-[10px] text-amber-400 font-mono font-bold bg-amber-400/15 px-1.5 py-0.5 rounded">
                #{activeFriend?.playerId || '100002'}
              </span>
            </div>
            <p className="text-[11px] text-[#8696a0] flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${friendPresence.online ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              <span>
                {friendPresence.online
                  ? 'Online'
                  : `Offline${friendPresence.lastSeen ? ` · ${formatLastSeen(friendPresence.lastSeen)}` : ''}`}
                {' · Accepted Friend'}
              </span>
            </p>
          </div>
        </div>

        {/* Right Header Actions: Search, Timer Badge, Swords */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Message Search Button */}
          <button
            onClick={() => setShowMessageSearch((prev) => !prev)}
            className={`p-2 rounded-full transition-colors cursor-pointer ${showMessageSearch ? 'bg-amber-400 text-black' : 'text-[#aebac1] hover:bg-[#374248] hover:text-white'}`}
            title="Search messages"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* 5-Minute Timer / Lock Badge */}
          {chatStatus.isUnlocked ? (
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 shadow-sm">
              <Clock className="w-3.5 h-3.5 text-amber-300" />
              <span className="text-xs font-mono font-bold tracking-wider">
                {formatTime(chatStatus.timeRemainingSeconds)}
              </span>
            </div>
          ) : (
            <button
              onClick={() => setPremiumModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/50 text-amber-300 hover:bg-amber-500/30 text-xs font-bold transition-all cursor-pointer shadow-sm"
              title="Session expired. Extend for ₹5"
            >
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Extend · ₹5</span>
            </button>
          )}

          <button
            onClick={['outgoing', 'connecting', 'active'].includes(callState) ? endVoiceCall : startVoiceCall}
            disabled={callState === 'incoming' || (!friendPresence.online && callState === 'idle')}
            className={`p-2 rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${['outgoing', 'connecting', 'active'].includes(callState) ? 'bg-rose-600 text-white hover:bg-rose-500' : 'text-[#aebac1] hover:bg-[#374248] hover:text-emerald-400'}`}
            title={['outgoing', 'connecting', 'active'].includes(callState) ? 'End voice call' : friendPresence.online ? 'Start voice call' : 'Friend is offline'}
          >
            {['outgoing', 'connecting', 'active'].includes(callState) ? <PhoneOff className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
          </button>

          {/* Challenge Friend */}
          <button
            onClick={handleChallengeFriend}
            className="p-2 rounded-full text-[#aebac1] hover:bg-[#374248] hover:text-amber-400 transition-colors cursor-pointer"
            title="Challenge this friend to a live chess match"
          >
            <Swords className="w-4 h-4" />
          </button>
        </div>
      </div>

      {(callState !== 'idle' || callError) && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-600 bg-[#101b24] p-5 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
              {callState === 'incoming' ? <Phone className="h-6 w-6 animate-pulse" /> : <Phone className="h-6 w-6" />}
            </div>
            <h3 className="font-bold text-white">
            {callState === 'incoming' ? `Incoming call · ringing from ${activeFriend?.username || activeFriend?.name || 'Friend'}`
                : callState === 'outgoing' ? 'Ringing…'
                  : callState === 'connecting' ? 'Connecting call…'
                    : callState === 'active' ? `Voice call · ${String(Math.floor(callElapsedSeconds / 60)).padStart(2, '0')}:${String(callElapsedSeconds % 60).padStart(2, '0')}` : 'Voice call'}
            </h3>
            {callError && <p className="mt-2 text-sm text-rose-300">{callError}</p>}
            {audioPlaybackBlocked && callState === 'active' && (
              <button
                onClick={() => remoteAudioRef.current?.play().then(() => setAudioPlaybackBlocked(false)).catch(() => setCallError('Could not play the other person’s microphone audio.'))}
                className="mt-3 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-black hover:bg-amber-400"
              >Enable call audio</button>
            )}
            {callState === 'incoming' ? (
              <div className="mt-5 flex justify-center gap-3">
                <button onClick={rejectVoiceCall} className="rounded-full bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-500">Decline</button>
                <button onClick={acceptVoiceCall} className="rounded-full bg-emerald-500 px-4 py-2 text-sm font-bold text-black hover:bg-emerald-400">Accept</button>
              </div>
            ) : callState === 'outgoing' || callState === 'connecting' || callState === 'active' ? (
              <button onClick={endVoiceCall} className="mt-5 rounded-full bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-500">End call</button>
            ) : (
              <button onClick={() => setCallError('')} className="mt-4 rounded-lg bg-slate-700 px-4 py-2 text-sm text-white hover:bg-slate-600">Close</button>
            )}
          </div>
          <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
        </div>
      )}

      {/* Message Search Bar (WhatsApp Style) */}
      {showMessageSearch && (
        <div className="p-2.5 bg-[#111b21] border-b border-[#222d34] flex items-center gap-2 animate-in slide-in-from-top-2 duration-150">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#8696a0]" />
            <input
              type="text"
              autoFocus
              value={messageSearchQuery}
              onChange={(e) => setMessageSearchQuery(e.target.value)}
              placeholder="Search messages in conversation..."
              className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-[#202c33] text-xs text-[#e9edef] placeholder-[#8696a0] border border-transparent focus:border-amber-400 outline-none"
            />
            {messageSearchQuery && (
              <button
                onClick={() => setMessageSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8696a0] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-[11px] text-[#8696a0] whitespace-nowrap">
            {visibleMessages.length} found
          </span>
        </div>
      )}

      {/* WhatsApp Chat Messages Canvas */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#0b141a] bg-opacity-95" style={{
        backgroundImage: `radial-gradient(#202c33 0.75px, transparent 0.75px)`,
        backgroundSize: '16px 16px'
      }}>
        {/* Tactical Unlock Announcement Banner */}
        {chatStatus.isUnlocked ? (
          <div className="max-w-md mx-auto p-3 rounded-xl bg-[#182229] border border-amber-400/40 text-xs text-amber-300 text-center space-y-1 shadow-md">
            <div className="flex items-center justify-center gap-1.5 font-bold">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Chat Unlocked for 5:00 Minutes!</span>
            </div>
            <p className="text-[11px] text-[#8696a0]">
              {chatStatus.unlockReason || 'Piece captured within first 5 moves verified.'} Session closes in {formatTime(chatStatus.timeRemainingSeconds)}.
            </p>
          </div>
        ) : (
          <div className="max-w-md mx-auto p-4 rounded-xl bg-[#182229] border border-amber-500/40 text-center space-y-2.5 shadow-md">
            <div className="w-9 h-9 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">5-Minute Chat Session Expired</h4>
              <p className="text-[11px] text-[#8696a0] mt-0.5 leading-relaxed">
                Unlock 5 more minutes by capturing an opponent piece within 5 moves, or extend with Premium for ₹5.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                onClick={handleChallengeFriend}
                className="px-3 py-1.5 rounded-lg bg-[#202c33] hover:bg-[#2a3942] text-amber-300 text-xs font-bold flex items-center gap-1 transition-colors border border-[#2a3942] cursor-pointer"
              >
                <Swords className="w-3 h-3" />
                <span>Play to Unlock</span>
              </button>
              <button
                onClick={() => setPremiumModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black text-xs font-extrabold flex items-center gap-1 transition-all cursor-pointer shadow-md"
              >
                <CreditCard className="w-3 h-3" />
                <span>Extend · ₹5</span>
              </button>
            </div>
          </div>
        )}

        {/* Load older messages button */}
        {hasMoreOlder && (
          <div className="flex justify-center my-2">
            <button
              onClick={loadOlderMessages}
              disabled={isLoadingOlder}
              className="px-3 py-1 text-xs text-amber-300 hover:text-amber-200 bg-[#182229] hover:bg-[#202c33] border border-[#2a3942] rounded-full flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {isLoadingOlder && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{isLoadingOlder ? 'Loading older messages...' : 'Load older messages'}</span>
            </button>
          </div>
        )}

        {/* Loading skeleton / indicator */}
        {isLoadingChat && chatMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-[#8696a0] gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
            <p className="text-xs">Loading messages...</p>
          </div>
        )}

        {/* Message Bubbles & Date Separators */}
        {groupedItems.length > 0 ? (
          groupedItems.map((item) => {
            if (item.type === 'date_separator') {
              return (
                <div key={item.id} className="flex justify-center my-3 select-none">
                  <span className="px-3 py-1 rounded-lg bg-[#182229] border border-[#222d34] text-[11px] text-[#8696a0] shadow-sm font-semibold tracking-wider">
                    {item.label}
                  </span>
                </div>
              );
            }

            const msg = item.data;
            const isMe = msg.senderId === user?.id;
            const isPending = msg.status === 'pending';
            const isFailed = msg.status === 'failed';

            return (
              <div
                key={item.id}
                className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} my-1`}
              >
                <div
                  className={`max-w-[80%] sm:max-w-[65%] px-3.5 py-2 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-md relative ${
                    isMe
                      ? isFailed
                        ? 'bg-rose-950/70 border border-rose-600/50 text-[#e9edef] rounded-tr-none'
                        : 'bg-amber-700 text-[#e9edef] rounded-tr-none'
                      : 'bg-[#202c33] text-[#e9edef] rounded-tl-none border border-[#2a3942]/50'
                  }`}
                >
                  <p className={`break-words select-text ${(msg.text || msg.message || '').startsWith('📞') ? 'font-semibold text-amber-100' : ''}`}>
                    {msg.text || msg.message}
                  </p>
                  
                  <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-[#8696a0] select-none">
                    <span>{formatMessageTime(msg)}</span>
                    {isMe && (
                      isPending ? (
                        <Clock className="w-3 h-3 text-amber-300/80 animate-pulse" title="Sending..." />
                      ) : isFailed ? (
                        <button
                          type="button"
                          onClick={() => retrySendMessage(msg)}
                          className="flex items-center gap-1 text-rose-300 hover:text-white font-bold ml-1 cursor-pointer"
                          title="Click to retry sending"
                        >
                          <AlertCircle className="w-3 h-3 text-rose-400" />
                          <span>Failed · Retry</span>
                          <RotateCcw className="w-2.5 h-2.5" />
                        </button>
                      ) : (
                        <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb]" title="Delivered" />
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })
        ) : !isLoadingChat ? (
          <p className="text-center text-xs text-[#8696a0] py-10 italic">
            {messageSearchQuery ? 'No messages matching search query.' : `No messages exchanged yet with ${activeFriend?.username || activeFriend?.name || 'this friend'}.`}
          </p>
        ) : null}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Prompts Bar */}
      <div className="px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none border-t border-[#222d34] bg-[#111b21]">
        {QUICK_PROMPTS.map((prompt, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setInputVal(prompt)}
            className="px-2.5 py-1 rounded-lg bg-[#202c33] hover:bg-[#2a3942] hover:border-amber-400 text-amber-300 font-medium text-[11px] whitespace-nowrap transition-colors cursor-pointer border border-[#2a3942]/70 shrink-0 shadow-sm"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Emoji Picker Popup */}
      {showEmojiPicker && (
        <div
          aria-label="Choose an emoji"
          className="max-h-40 overflow-y-auto p-2.5 bg-[#202c33] border-t border-[#2a3942] grid grid-cols-8 sm:grid-cols-12 gap-1.5 animate-in slide-in-from-bottom-2 duration-150"
        >
          {CHESS_EMOJIS.map((emoji, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Insert ${emoji}`}
              onClick={() => {
                setInputVal((prev) => prev + emoji);
                setShowEmojiPicker(false);
              }}
              className="text-lg p-1.5 hover:bg-[#374248] rounded-lg transition-colors cursor-pointer"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {/* WhatsApp Message Input Bar */}
      <div className="p-2.5 sm:p-3 bg-[#202c33] border-t border-[#2a3942]">
        {sendError && (
          <p className="text-[11px] text-rose-400 mb-2 font-medium flex items-center gap-1">
            <AlertCircle className="w-3 h-3" />
            <span>{sendError}</span>
          </p>
        )}

        <form onSubmit={handleSendMessage} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEmojiPicker((prev) => !prev)}
            disabled={!canMessageActiveFriend || isSendingMessage}
            className="p-2 text-[#aebac1] hover:text-white disabled:opacity-40 transition-colors"
            title="Emoji picker"
          >
            <Smile className="w-5 h-5" />
          </button>

          <input
            type="text"
            disabled={!canMessageActiveFriend && !isHintSelected}
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder={
              canMessageActiveFriend
                ? 'Type a message...'
                : 'Select a hint option above, or capture piece within 5 moves to unlock free chat.'
            }
            className="flex-1 bg-[#2a3942] border border-transparent focus:border-amber-400 disabled:opacity-50 text-xs sm:text-sm text-[#e9edef] placeholder-[#8696a0] px-4 py-2.5 rounded-xl outline-none transition-colors"
          />

          <button
            type="submit"
            disabled={!canSendMessage || !inputVal.trim()}
            className="w-10 h-10 rounded-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-black flex items-center justify-center transition-all cursor-pointer shadow-md shrink-0"
            title="Send"
          >
            <Send className="w-4 h-4 text-black ml-0.5" />
          </button>
        </form>
      </div>
    </div>
  );

  // If rendered in-place inside Dashboard in place of chessboard
  if (embedded) {
    return (
      <div className="w-full h-[calc(100dvh-170px)] max-h-none sm:h-[620px] sm:max-h-[75vh] flex flex-col rounded-3xl overflow-hidden shadow-2xl border border-[#2a3942]">
        {renderConversation()}

        {/* Premium ₹5 Modal */}
        {renderPremiumModal()}
      </div>
    );
  }

  // Helper for Premium ₹5 Modal
  function renderPremiumModal() {
    if (!premiumModalOpen) return null;

    const handleInitiatePayment = () => {
      // Prepared frontend payment gateway integration (Razorpay / UPI / Cards).
      // Per instructions: "Do not simulate successful payments or unlock premium chat without valid payment confirmation."
      // "If no payment gateway exists, prepare the frontend for payment integration."
      if (typeof window !== 'undefined' && window.Razorpay) {
        // Razorpay SDK is detected: prepare checkout
        setPaymentStatusMessage('Connecting to Razorpay payment gateway...');
      } else {
        setPaymentStatusMessage(
          '⚠️ Payment Gateway Integration Ready: Server-side payment gateway credentials (Razorpay/Cashfree API keys) are required for live ₹5 transactions. In accordance with strict payment rules, chat session cannot be unlocked without verified payment gateway confirmation.'
        );
      }
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
        <div className="relative w-full max-w-md rounded-3xl bg-[#0c1424] border-2 border-amber-400/80 p-6 shadow-2xl space-y-4">
          <button
            onClick={() => {
              setPremiumModalOpen(false);
              setPaymentStatusMessage('');
            }}
            className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-xl"
            aria-label="Close premium modal"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto shadow-md">
              <CreditCard className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-white">Extend Chat Session (+5 Minutes)</h3>
            <p className="text-xs text-slate-300">
              Continue messaging with <strong className="text-amber-300">{activeFriend?.username || activeFriend?.name || 'Friend'}</strong>
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#070b14] border border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-400 font-semibold">Premium Extension:</span>
            <span className="text-lg font-black text-amber-400 font-mono">₹5.00</span>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-bold text-slate-400 block uppercase">
              Select Payment Gateway Method:
            </label>
            {[
              { id: 'upi_gpay', label: 'Google Pay (UPI)', icon: 'G' },
              { id: 'upi_phonepe', label: 'PhonePe', icon: 'पे' },
              { id: 'upi_paytm', label: 'Paytm UPI', icon: 'P' },
              { id: 'card', label: 'Credit / Debit Card', icon: '💳' },
              { id: 'upi_custom', label: 'Enter UPI ID', icon: '@' },
            ].map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPaymentMethod(id)}
                className={`w-full p-2.5 rounded-xl bg-slate-900 border text-xs font-bold text-slate-200 flex items-center justify-between transition-colors ${
                  paymentMethod === id ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-slate-800 text-amber-300 grid place-items-center text-[10px]">
                    {icon}
                  </span>
                  <span>{label}</span>
                </span>
                <span className="text-[10px] text-amber-400 uppercase font-mono">₹5</span>
              </button>
            ))}
          </div>

          {paymentMethod === 'upi_custom' && (
            <input
              type="text"
              value={paymentUpiId}
              onChange={(e) => setPaymentUpiId(e.target.value)}
              placeholder="username@bank (e.g. user@okhdfcbank)"
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
            />
          )}

          {paymentStatusMessage && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed">
              {paymentStatusMessage}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPremiumModalOpen(false);
                setPaymentStatusMessage('');
              }}
              className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleInitiatePayment}
              className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs uppercase tracking-wider shadow-md"
            >
              Pay ₹5 · Proceed
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full 2-Pane WhatsApp Layout for Chat Page View
  return (
    <div className="w-full max-w-7xl mx-auto px-1.5 sm:px-4 py-2 sm:py-4 md:py-6 h-[calc(100dvh-145px)] md:h-[calc(100vh-80px)] min-h-0 md:min-h-[640px] flex flex-col font-sans">
      
      {/* Top Notification Bar: Pending Friend Requests */}
      {pendingRequests.length > 0 && (
        <div className="mb-3 p-3 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-[#0e182a] to-[#0e182a] border border-amber-500/50 shadow-lg animate-in slide-in-from-top-3 duration-200">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
                <Users className="w-4 h-4 animate-bounce" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-extrabold text-white flex items-center gap-1.5">
                  <span>Incoming Friend Requests</span>
                  <span className="px-2 py-0.2 rounded-full bg-amber-500 text-black text-[10px] font-black">
                    {pendingRequests.length}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-300">
                  Accept to chat with accepted friends.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#070b14] border border-amber-500/40 text-xs"
                >
                  <span className="font-bold text-white">
                    {req.senderUsername} <span className="text-amber-400 font-mono">(#{req.senderPlayerId})</span>
                  </span>
                  <button
                    onClick={() => handleRespondRequest(req.id, 'accept')}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-[11px] flex items-center gap-1 transition-all cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    <span>Accept</span>
                  </button>
                  <button
                    onClick={() => handleRespondRequest(req.id, 'reject')}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[11px] flex items-center gap-1 transition-all cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    <span>Reject</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Two-Pane WhatsApp Container */}
      <div className="flex-1 min-h-0 flex overflow-hidden rounded-2xl sm:rounded-3xl bg-[#090e18] border border-amber-500/30 shadow-2xl relative">
        
        {/* Left Sidebar: Friends List & Add Friend */}
        <div className={`w-full md:w-80 lg:w-96 border-r border-[#222d34] flex flex-col bg-[#111b21] ${
          mobileView === 'chat' ? 'hidden md:flex' : 'flex'
        }`}>
          
          <div className="p-4 border-b border-[#222d34] space-y-3 bg-[#202c33]">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                <span>Friends</span>
              </h2>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#111b21] text-amber-400 font-mono font-bold">
                {friendsList.length} Friends
              </span>
            </div>

            {/* User's Own ID Badge */}
            <div 
              onClick={handleCopyMyId}
              className="p-2.5 rounded-xl bg-[#111b21] border border-[#2a3942] flex items-center justify-between cursor-pointer hover:bg-[#182229] transition-all group"
              title="Click to copy your Game ID"
            >
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Your Game ID:</span>
                <span className="text-xs sm:text-sm font-black font-mono text-amber-400">
                  #{user?.playerId || '100001'}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[11px] text-amber-400 font-bold">
                {copiedMyId ? 'Copied!' : 'Copy ID'}
              </div>
            </div>

            {/* Add Friend Form */}
            <form onSubmit={handleAddFriend} className="space-y-1.5 pt-1">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={10}
                  value={addFriendInput}
                  onChange={(e) => setAddFriendInput(e.target.value)}
                  placeholder="Enter 6-digit Game ID..."
                  className="flex-1 bg-[#111b21] border border-[#2a3942] focus:border-amber-400 text-xs text-white placeholder-slate-500 px-3 py-2 rounded-xl outline-none font-mono"
                />
                <button
                  type="submit"
                  disabled={addFriendLoading || !addFriendInput.trim()}
                  className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-extrabold text-xs flex items-center gap-1 shrink-0 cursor-pointer shadow-md"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{addFriendLoading ? '...' : 'Add'}</span>
                </button>
              </div>

              {addFriendFeedback && (
                <div className={`p-2 rounded-xl text-[11px] font-medium flex items-center gap-1.5 ${
                  addFriendFeedback.type === 'success' 
                    ? 'bg-amber-500/15 border border-amber-500/40 text-amber-300'
                    : 'bg-rose-500/15 border border-rose-500/40 text-rose-300'
                }`}>
                  <span>{addFriendFeedback.message}</span>
                </div>
              )}
            </form>

            {/* Filter Friends Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search chats or start new..."
                className="w-full pl-9 pr-3 py-1.5 bg-[#111b21] border border-[#2a3942] focus:border-amber-400 rounded-xl text-xs text-slate-200 placeholder-slate-500 outline-none"
              />
            </div>
          </div>

          {/* Friends List Container */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredFriends.length > 0 ? (
              filteredFriends.map((friend) => {
                const friendId = friend.id || friend.playerId;
                const isSelected = selectedFriendId === friendId;

                return (
                  <div
                    key={friendId}
                    onClick={() => {
                      if (selectedFriendId !== friendId) {
                        setChatMessages([]);
                        setSelectedFriendId(friendId);
                      }
                      setMobileView('chat');
                    }}
                    className={`p-3 rounded-2xl flex items-center justify-between gap-3 cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-[#2a3942] border border-amber-400/40 shadow-md'
                        : 'bg-[#111b21]/60 hover:bg-[#202c33] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 text-black flex items-center justify-center font-black text-sm shadow-md overflow-hidden">
                          {(friend.profilePicture || friend.profile_picture || friend.avatar) ? (
                            <img src={friend.profilePicture || friend.profile_picture || friend.avatar} alt="" className="w-full h-full object-cover" />
                          ) : (friend.username || friend.name || 'P')[0].toUpperCase()}
                        </div>
                        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-400 border-2 border-[#111b21]" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h4 className="text-xs sm:text-sm font-extrabold text-white truncate">
                            {friend.username || friend.name}
                          </h4>
                          <span className="text-[10px] text-amber-400 font-mono font-bold">
                            #{friend.playerId}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696a0] truncate">
                          ELO {friend.rating || 1200} • Chat Available
                        </p>
                      </div>
                    </div>

                    <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${
                      isSelected ? 'text-amber-400 translate-x-0.5' : 'text-slate-600'
                    }`} />
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center space-y-3 my-auto">
                <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-amber-400 mx-auto">
                  <UserPlus className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">No Friends Yet</h4>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    Enter a player's 6-digit Game ID above to send a request.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Active Conversation Pane */}
        <div className={`flex-1 flex flex-col bg-[#0b141a] ${
          mobileView === 'list' ? 'hidden md:flex' : 'flex'
        }`}>
          {activeFriend ? (
            renderConversation()
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-[#202c33] border border-[#2a3942] flex items-center justify-center text-amber-400">
                <Users className="w-8 h-8" />
              </div>
              <div className="max-w-sm space-y-1">
                <h3 className="text-lg font-bold text-white">Select a Friend to Chat</h3>
                <p className="text-xs text-slate-400">
                  Pick a friend from the left sidebar to start messaging.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Premium ₹5 Modal */}
      {renderPremiumModal()}
    </div>
  );
}
