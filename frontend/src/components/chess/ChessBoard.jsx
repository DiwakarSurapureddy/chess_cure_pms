import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { Chess } from 'chess.js';
import ChessPiece from './ChessPiece';
import {
  RotateCcw,
  RotateCw,
  Lightbulb,
  Undo2,
  Swords,
  User,
  Bot,
  Volume2,
  VolumeX,
  Crown,
  ChevronRight,
  Shield,
  HelpCircle,
  X,
  Trophy,
  Award,
  Flag,
  TrendingUp,
  TrendingDown,
  Quote,
  Frown
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAuth } from '../../context/AuthContext';
import { useSecretChat } from '../../context/SecretChatContext';
import { playChessSound } from '../../utils/sound';
import { getSmartEngineMove } from '../../utils/chessEngine';
import api from '../../services/api';

export { playChessSound };

const CHESS_LOSER_QUOTES = [
  { text: "You may learn much more from a game you lose than from a game you win.", author: "José Raúl Capablanca" },
  { text: "Chess is life in miniature. Every defeat is a lesson to master.", author: "Garry Kasparov" },
  { text: "Even the greatest grandmasters were once beginners who never gave up.", author: "Chess Wisdom" },
  { text: "Defeat is not the end; it is simply the training ground for true champions.", author: "Chess Proverb" },
  { text: "Tactics flow from a superior position. Analyze your mistakes and strike back stronger.", author: "Bobby Fischer" },
  { text: "A strong player is always humble in defeat and determined in the next battle.", author: "Magnus Carlsen" },
  { text: "In chess, as in life, mistakes are the stepping stones to wisdom.", author: "Viswanathan Anand" },
];

const getRandomQuote = () => {
  return CHESS_LOSER_QUOTES[Math.floor(Math.random() * CHESS_LOSER_QUOTES.length)];
};

const computeCapturedPieces = (chessInst) => {
  const whiteCaps = [];
  const blackCaps = [];
  try {
    const hist = chessInst.history({ verbose: true });
    hist.forEach((m) => {
      if (m.captured) {
        if (m.color === 'w') whiteCaps.push(m.captured);
        else blackCaps.push(m.captured);
      }
    });
  } catch (e) { }
  return { white: whiteCaps, black: blackCaps };
};

const getKingInCheckSquare = (chessInst) => {
  if (!chessInst.inCheck()) return null;
  const curTurn = chessInst.turn();
  const fileChars = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (let r = 1; r <= 8; r++) {
    for (const f of fileChars) {
      const sq = `${f}${r}`;
      const p = chessInst.get(sq);
      if (p && p.type === 'k' && p.color === curTurn) {
        return sq;
      }
    }
  }
  return null;
};

const ChessBoard = forwardRef(function ChessBoard({
  gameMode = 'computer', // 'computer' | 'two-player' | 'online'
  aiDifficulty = 'intermediate',
  initialPlayerColor = 'w', // 'w' (White) | 'b' (Black)
  player1Name,
  player2Name,
  onlineGameId,
  onSecretMoveDetected,
  onGameOver,
  onNavigate,
  onOnlineMatchCancelled,
  onChatUnlockInPlace,
}, ref) {
  const { user, preferences, token, activeOnlineMatch, friendsList = [] } = useAuth();
  const { unlockSecretChat, isChatUnlocked } = useSecretChat();
  const showInstructions = preferences?.showInstructions ?? true;

  const [chess] = useState(() => {
    const instance = new Chess();
    if (gameMode === 'computer') {
      try {
        const raw = localStorage.getItem('cc_saved_computer_game') || sessionStorage.getItem('cc_saved_computer_game');
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved && !saved.isGameOver) {
            if (Array.isArray(saved.moves) && saved.moves.length > 0) {
              for (const m of saved.moves) {
                try { instance.move(m); } catch (e) {}
              }
            } else if (saved.pgn) {
              try { instance.loadPgn(saved.pgn); } catch (e) {}
            } else if (saved.fen && saved.fen !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') {
              try { instance.load(saved.fen); } catch (e) {}
            }
          }
        }
      } catch (e) {}
    }
    return instance;
  });

  const [board, setBoard] = useState(() => chess.board());
  const [playerColor, setPlayerColor] = useState(() => {
    if (gameMode === 'computer') {
      try {
        const raw = localStorage.getItem('cc_saved_computer_game') || sessionStorage.getItem('cc_saved_computer_game');
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved?.playerColor && !saved.isGameOver) return saved.playerColor;
        }
      } catch (e) {}
    }
    return initialPlayerColor;
  });
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [legalMoves, setLegalMoves] = useState([]);
  const [lastMove, setLastMove] = useState(() => {
    const verboseHist = chess.history({ verbose: true });
    if (verboseHist.length > 0) {
      const lm = verboseHist[verboseHist.length - 1];
      return { from: lm.from, to: lm.to };
    }
    return null;
  });
  const [turn, setTurn] = useState(() => chess.turn());
  const [history, setHistory] = useState(() => [...chess.history()]);
  const [gameStatus, setGameStatus] = useState('In Progress');
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [hintSquare, setHintSquare] = useState(null);
  const [hintCount, setHintCount] = useState(3);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [showSideModal, setShowSideModal] = useState(false);
  const [onlineConnected, setOnlineConnected] = useState(false);
  const [onlineOpponentStatus, setOnlineOpponentStatus] = useState('');
  const [onlineCancelModalOpen, setOnlineCancelModalOpen] = useState(false);
  const [capturedPieces, setCapturedPieces] = useState(() => computeCapturedPieces(chess));
  const [kingInCheck, setKingInCheck] = useState(() => getKingInCheckSquare(chess));

  const socketRef = useRef(null);
  const chatUnlockHandledRef = useRef(new Set());
  const chatUnlockCountRef = useRef(0);
  const round1UnlockPlyRef = useRef(null);
  const round2WindowStartPlyRef = useRef(null);
  const prevChatUnlockedRef = useRef(false);

  useEffect(() => {
    if (prevChatUnlockedRef.current && !isChatUnlocked) {
      // Returned from chat session - start Window 2
      if (chatUnlockCountRef.current === 1 && round2WindowStartPlyRef.current === null) {
        round2WindowStartPlyRef.current = chess.history().length + 1;
      }
    }
    prevChatUnlockedRef.current = Boolean(isChatUnlocked);
  }, [isChatUnlocked, chess]);

  // Handle piece capture within 5 moves (max 2 times per game)
  // Round 1: first 5 moves (moveCount <= 10)
  // Round 2: within next 5 moves (10 half-moves / plies) after Round 1
  // After 2 times are completed: game continues normally without chat interruptions!
  const unlockChatAfterCapture = async (move) => {
    if (!move?.captured) return;
    const moveCount = chess.history().length;
    
    let eligibleRound = 0;
    if (chatUnlockCountRef.current === 0) {
      if (moveCount <= 10) {
        eligibleRound = 1;
        chatUnlockCountRef.current = 1;
        round1UnlockPlyRef.current = moveCount;
      }
    } else if (chatUnlockCountRef.current === 1) {
      const windowStart = round2WindowStartPlyRef.current ?? (round1UnlockPlyRef.current ? round1UnlockPlyRef.current + 1 : 1);
      const pliesSince = moveCount - windowStart + 1;
      if (pliesSince <= 10) {
        eligibleRound = 2;
        chatUnlockCountRef.current = 2;
      }
    }

    // If 2 times are already completed or not within 5-move window, do not unlock - game continues normally!
    if (!eligibleRound) return;

    const reason = eligibleRound === 1
      ? `Captured opponent piece (${move.captured.toUpperCase()}) on move ${Math.ceil(moveCount / 2)} (Chat 1 of 2)`
      : `Captured opponent piece (${move.captured.toUpperCase()}) within 5 moves (Chat 2 of 2)`;

    // In online mode, chat unlock is strictly driven by the server WebSocket broadcast
    // so BOTH players open chat simultaneously at the exact same millisecond with identical countdowns!
    if (gameMode === 'online') return;

    // 1. VS COMPUTER: open the full chat page
    if (gameMode === 'computer') {
      const unlockKey = `computer_capture_round_${eligibleRound}`;
      if (chatUnlockHandledRef.current.has(unlockKey)) return;
      chatUnlockHandledRef.current.add(unlockKey);

      unlockSecretChat({
        reason,
        durationSeconds: 300,
      });

      // Clear single opponent override so user can chat with ANY friend from full list
      try {
        if (user?.id) localStorage.removeItem(`cc_selected_chat_opponent_${user.id}`);
        localStorage.removeItem('cc_selected_chat_opponent');
      } catch (e) { }

      if (onSecretMoveDetected) {
        onSecretMoveDetected({ type: 'capture_within_5', reason, round: eligibleRound });
      }

      if (onNavigate) {
        onNavigate('chat');
      }
      return;
    }

    // 2. VS FRIEND (two-player) OR ONLINE: chat of that specific friend visible in place of chessboard
    let targetFriend = null;
    if (gameMode === 'online') {
      let oppId = activeOnlineMatch?.opponentPlayerId || activeOnlineMatch?.opponentId;
      let oppName = activeOnlineMatch?.opponentName || player2Name || 'Online Friend';
      if (user && (oppId === user.id || oppId === user.playerId || oppName === user.username)) {
        const otherName = activeOnlineMatch?.player1 === user.username ? activeOnlineMatch?.player2 : activeOnlineMatch?.player1;
        if (otherName && otherName !== user.username) {
          oppName = otherName;
          const matched = friendsList.find((f) => f.username === otherName || f.name === otherName);
          oppId = matched?.id || matched?.playerId || otherName;
        }
      }
      targetFriend = {
        id: oppId,
        playerId: oppId,
        name: oppName,
        username: oppName,
        mode: 'online',
      };
    } else {
      // two-player mode
      const matched = friendsList.find((f) =>
        f.username === player2Name || f.name === player2Name || f.playerId === player2Name || f.id === player2Name
      );
      if (matched) {
        targetFriend = {
          id: matched.id || matched.playerId,
          playerId: matched.playerId || matched.id,
          name: matched.username || matched.name,
          username: matched.username || matched.name,
          mode: 'two-player',
        };
      } else {
        targetFriend = {
          id: player2Name || 'friend_p2',
          playerId: player2Name || 'friend_p2',
          name: player2Name || 'Friend',
          username: player2Name || 'Friend',
          mode: 'two-player',
        };
      }
    }

    const friendParam = targetFriend.id || targetFriend.playerId;
    const unlockKey = `${onlineGameId || gameMode}:${friendParam}:round_${eligibleRound}`;
    if (chatUnlockHandledRef.current.has(unlockKey)) return;
    chatUnlockHandledRef.current.add(unlockKey);

    const expiresAt = new Date(Date.now() + 300 * 1000).toISOString();

    if (token && friendParam && friendParam !== 'friend_p2') {
      api.unlockChat(token, friendParam, {
        game_id: onlineGameId || null,
        reason,
      }).catch((err) => console.warn('Unlock chat error:', err));
    }

    try {
      const payload = JSON.stringify({
        ...targetFriend,
        isUnlocked: true,
        expiresAt,
        timeRemainingSeconds: 300,
        unlockReason: reason,
      });
      if (user?.id) localStorage.setItem(`cc_selected_chat_opponent_${user.id}`, payload);
      localStorage.setItem('cc_selected_chat_opponent', payload);
    } catch (e) { }

    unlockSecretChat({
      friendId: friendParam,
      reason,
      durationSeconds: 300,
    });

    if (onSecretMoveDetected) {
      onSecretMoveDetected({ type: 'capture_within_5', reason, round: eligibleRound });
    }

    // Display that friend's chat in place of the chessboard
    if (onChatUnlockInPlace) {
      onChatUnlockInPlace(targetFriend);
    } else if (onNavigate) {
      onNavigate('chat');
    }
  };

  // Restore saved computer match state on mount if available
  useEffect(() => {
    if (gameMode === 'computer') {
      try {
        const raw = localStorage.getItem('cc_saved_computer_game') || sessionStorage.getItem('cc_saved_computer_game');
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved && !saved.isGameOver) {
            if (saved.chatUnlockCount) chatUnlockCountRef.current = saved.chatUnlockCount;
            if (saved.round1UnlockPly) round1UnlockPlyRef.current = saved.round1UnlockPly;
            if (saved.round2WindowStartPly) round2WindowStartPlyRef.current = saved.round2WindowStartPly;

            if (chess.history().length === 0 && Array.isArray(saved.moves) && saved.moves.length > 0) {
              chess.reset();
              for (const m of saved.moves) {
                try { chess.move(m); } catch (e) {}
              }
              setBoard(chess.board());
              setTurn(chess.turn());
              setHistory([...chess.history()]);
              setCapturedPieces(computeCapturedPieces(chess));
              setKingInCheck(getKingInCheckSquare(chess));
              const verboseHist = chess.history({ verbose: true });
              if (verboseHist.length > 0) {
                const lm = verboseHist[verboseHist.length - 1];
                setLastMove({ from: lm.from, to: lm.to });
              }
            }

            if (saved.playerColor) setPlayerColor(saved.playerColor);

            // If it's Computer's turn when restored, trigger AI move!
            const currentColor = saved.playerColor || playerColor;
            if (chess.turn() !== currentColor && !chess.isGameOver()) {
              makeAiMove(chess);
            }
          }
        }
      } catch (e) {
        console.warn('Failed to restore computer game state:', e);
      }
    }
  }, [gameMode]);

  // Winner Game Over Modal State
  const [gameOverModal, setGameOverModal] = useState({
    isOpen: false,
    winner: null,
    winnerName: '',
    title: '',
    subtitle: '',
    method: 'Checkmate',
    isDraw: false,
    isUserWin: false,
    ratingChange: '+0',
    quote: null,
    moves: 0,
  });

  const aiTimeoutRef = useRef(null);
  const prevGameModeRef = useRef(gameMode);
  const lastPlayerMoveRef = useRef(null);

  // Update board state & check game over conditions
  const refreshBoard = () => {
    setBoard(chess.board());
    setTurn(chess.turn());
    setHistory([...chess.history()]);
    setCapturedPieces(computeCapturedPieces(chess));
    if (gameMode === 'computer') {
      try {
        if (chess.isGameOver()) {
          sessionStorage.removeItem('cc_saved_computer_game');
          localStorage.removeItem('cc_saved_computer_game');
        } else if (chess.history().length > 0) {
          const verboseHist = chess.history({ verbose: true });
          const lm = verboseHist.length > 0 ? { from: verboseHist[verboseHist.length - 1].from, to: verboseHist[verboseHist.length - 1].to } : null;
          const gameData = {
            fen: chess.fen(),
            pgn: chess.pgn(),
            moves: chess.history(),
            chatUnlockCount: chatUnlockCountRef.current,
            round1UnlockPly: round1UnlockPlyRef.current,
            round2WindowStartPly: round2WindowStartPlyRef.current,
            capturedPieces: computeCapturedPieces(chess),
            playerColor,
            aiDifficulty,
            lastMove: lm,
            isGameOver: false,
          };
          sessionStorage.setItem('cc_saved_computer_game', JSON.stringify(gameData));
          localStorage.setItem('cc_saved_computer_game', JSON.stringify(gameData));
        } else {
          sessionStorage.removeItem('cc_saved_computer_game');
          localStorage.removeItem('cc_saved_computer_game');
        }
      } catch (e) {}
    }
    const inCheckSquare = getKingInCheckSquare(chess);
    setKingInCheck(inCheckSquare);

    if (chess.isCheckmate()) {
      // The side whose turn it is has no legal moves and is in check -> the OTHER side won!
      const winningColor = chess.turn() === 'w' ? 'b' : 'w';
      const isWhiteWinner = winningColor === 'w';

      let winnerTitle = '';
      let winnerName = '';
      let winnerSubtitle = '';
      let isUserWin = false;
      let ratingChange = '+0';
      let quote = null;

      if (gameMode === 'computer') {
        const userWon = winningColor === playerColor;
        const currentUserName = user?.username || user?.name || 'You';
        if (userWon) {
          isUserWin = true;
          winnerTitle = 'VICTORY! YOU WON!';
          winnerName = currentUserName;
          winnerSubtitle = `Outstanding Checkmate! You defeated Computer in a masterclass duel.`;
          ratingChange = '+25';
          try {
            confetti({ particleCount: 140, spread: 85, origin: { y: 0.55 } });
          } catch (e) { }
        } else {
          isUserWin = false;
          winnerTitle = 'YOU LOST THE GAME';
          winnerName = 'Computer';
          winnerSubtitle = 'Better luck next time! Computer delivered checkmate.';
          ratingChange = '-25';
          quote = getRandomQuote();
        }
      } else if (gameMode === 'online') {
        const isUserWinOnline = winningColor === playerColor;
        const currentUserName = user?.username || user?.name || (playerColor === 'w' ? player1Name : player2Name) || 'You';
        const oppName = activeOnlineMatch?.opponentName || (playerColor === 'w' ? player2Name : player1Name) || 'Opponent';

        if (isUserWinOnline) {
          isUserWin = true;
          winnerTitle = 'VICTORY! YOU WON!';
          winnerName = currentUserName;
          winnerSubtitle = `Outstanding Checkmate! You claimed glorious victory against ${oppName}.`;
          ratingChange = '+25';
          try {
            confetti({ particleCount: 140, spread: 85, origin: { y: 0.55 } });
          } catch (e) { }
        } else {
          isUserWin = false;
          winnerTitle = 'YOU LOST THE GAME';
          winnerName = oppName;
          winnerSubtitle = `Better luck next time! ${oppName} delivered checkmate. Learn from this match and strike back stronger.`;
          ratingChange = '-25';
          quote = getRandomQuote();
        }
      } else {
        // Two-Player / Pass & Play on same screen
        const p1 = player1Name || user?.username || user?.name || 'Player 1 (White)';
        const p2 = player2Name || 'Player 2 (Black)';
        winnerName = isWhiteWinner ? p1 : p2;
        winnerTitle = `${winnerName.toUpperCase()} WINS!`;
        winnerSubtitle = `Checkmate! ${winnerName} claimed glorious victory.`;
        isUserWin = true;
        ratingChange = '+25';
        try {
          confetti({ particleCount: 140, spread: 85, origin: { y: 0.55 } });
        } catch (e) { }
      }

      setGameOverModal({
        isOpen: true,
        winner: winningColor,
        winnerName,
        title: winnerTitle,
        subtitle: winnerSubtitle,
        method: 'Checkmate',
        isDraw: false,
        isUserWin,
        ratingChange,
        quote,
        moves: chess.history().length,
      });

      setGameStatus(isUserWin ? `Victory! ${winnerName} Wins` : `Checkmate! ${winnerName} Wins`);

      if (onGameOver) {
        onGameOver({
          result: isUserWin ? 'Won' : 'Lost',
          winnerName,
          method: 'Checkmate',
          moves: chess.history().length,
          ratingChange,
        });
      }
    } else if (chess.isStalemate()) {
      setGameOverModal({
        isOpen: true,
        winner: 'draw',
        winnerName: 'Stalemate',
        title: 'STALEMATE DETECTED!',
        subtitle: `${chess.turn() === 'w' ? 'White' : 'Black'} has no legal moves and King is not in check. Game drawn by Stalemate.`,
        method: 'Stalemate',
        isDraw: true,
        isUserWin: false,
        ratingChange: '+0',
        quote: null,
        moves: chess.history().length,
      });
      setGameStatus('Draw by Stalemate');
      if (onGameOver) {
        onGameOver({
          result: 'Draw',
          winnerName: 'Stalemate',
          method: 'Stalemate',
          moves: chess.history().length,
          ratingChange: '+0',
        });
      }
    } else if (chess.isDraw()) {
      setGameOverModal({
        isOpen: true,
        winner: 'draw',
        winnerName: 'Draw',
        title: 'GAME DRAWN!',
        subtitle: 'Neither side could deliver checkmate (Repetition or 50-move rule).',
        method: 'Draw',
        isDraw: true,
        isUserWin: false,
        ratingChange: '+0',
        quote: null,
        moves: chess.history().length,
      });
      setGameStatus('Draw (Repetition / 50-move rule)');
      if (onGameOver) {
        onGameOver({
          result: 'Draw',
          winnerName: 'Draw',
          method: 'Draw',
          moves: chess.history().length,
          ratingChange: '+0',
        });
      }
    } else if (chess.inCheck()) {
      setGameStatus('Check! King in Check');
    } else {
      setGameStatus('In Progress');
    }
  };

  // Sync playerColor with initialPlayerColor prop
  useEffect(() => {
    if (initialPlayerColor) {
      setPlayerColor(initialPlayerColor);
    }
  }, [initialPlayerColor]);

  const getOpponentInfo = () => {
    if (gameMode === 'online') {
      let oppName = playerColor === 'w' ? (player2Name || 'Opponent') : (player1Name || 'Opponent');
      let oppId = activeOnlineMatch?.opponentPlayerId || activeOnlineMatch?.opponentId || oppName;
      if (user && (oppId === user.id || oppId === user.playerId || oppName === user.username)) {
        const otherName = activeOnlineMatch?.player1 === user.username ? activeOnlineMatch?.player2 : activeOnlineMatch?.player1;
        if (otherName && otherName !== user.username) {
          oppName = otherName;
          const matched = friendsList.find((f) => f.username === otherName || f.name === otherName);
          oppId = matched?.id || matched?.playerId || otherName;
        }
      }
      return { id: oppId, name: oppName, mode: 'online' };
    } else if (gameMode === 'two-player') {
      const oppName = player2Name || 'Friend';
      return { id: oppName, name: oppName, mode: 'two-player' };
    } else {
      return { id: 'computer', name: 'Computer', mode: 'computer' };
    }
  };

  // Online Multiplayer Live WebSocket synchronization & State Management
  const handleOnlineChatUnlock = (gameData) => {
    if (!gameData?.chat_unlocked) return;
    const opp = getOpponentInfo();
    const roundNumber = gameData.chat_unlock_count || 1;
    if (chatUnlockCountRef.current < roundNumber) {
      chatUnlockCountRef.current = roundNumber;
    }
    const reason = gameData.chat_unlock_reason || (roundNumber === 2 ? 'Piece captured within 5 moves (Chat 2 of 2)' : 'Piece captured within first 5 moves (Chat 1 of 2)');
    let rawOppId = activeOnlineMatch?.opponentPlayerId || activeOnlineMatch?.opponentId || opp.id;
    if (user && (rawOppId === user.id || rawOppId === user.playerId)) {
      rawOppId = opp.id;
    }
    const matched = friendsList.find((f) =>
      (rawOppId && (f.id === rawOppId || f.playerId === rawOppId)) ||
      (opp.name && (f.username === opp.name || f.name === opp.name))
    );
    const oppId = matched?.id || rawOppId;
    const targetFriend = matched ? {
      ...matched,
      id: matched.id,
      playerId: matched.playerId || rawOppId,
      name: matched.username || matched.name || opp.name,
      username: matched.username || matched.name || opp.name,
      mode: 'online',
    } : {
      id: rawOppId,
      playerId: rawOppId,
      name: opp.name,
      username: opp.name,
      mode: 'online',
    };
    const unlockKey = `${onlineGameId || 'online'}:${oppId}:round_${roundNumber}`;
    if (!chatUnlockHandledRef.current.has(unlockKey)) {
      chatUnlockHandledRef.current.add(unlockKey);
      if (token && oppId && (!user || (oppId !== user.id && oppId !== user.playerId))) {
        api.unlockChat(token, oppId, { reason, game_id: onlineGameId }).catch(() => { });
      }
      const rawExp = gameData.chat_expires_at;
      const normalizedExp = rawExp
        ? (rawExp.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(rawExp) ? rawExp : rawExp + 'Z')
        : new Date(Date.now() + 300 * 1000).toISOString();
      const expiresAt = normalizedExp;
      const expTime = new Date(expiresAt).getTime();
      const timeRemaining = (typeof gameData.chat_time_remaining === 'number' && gameData.chat_time_remaining > 0)
        ? gameData.chat_time_remaining
        : Math.max(0, Math.floor((expTime - Date.now()) / 1000)) || 300;

      try {
        const payload = JSON.stringify({
          ...targetFriend,
          isUnlocked: true,
          expiresAt,
          timeRemainingSeconds: timeRemaining,
          unlockReason: reason,
        });
        if (user?.id) localStorage.setItem(`cc_selected_chat_opponent_${user.id}`, payload);
        localStorage.setItem('cc_selected_chat_opponent', payload);
      } catch (e) { }

      unlockSecretChat({
        friendId: oppId,
        reason,
        durationSeconds: timeRemaining,
        expiresAt,
      });

      if (onChatUnlockInPlace) {
        onChatUnlockInPlace({
          ...targetFriend,
          expiresAt,
          timeRemaining,
        });
      } else if (onNavigate) {
        onNavigate('chat');
      }
    }
  };

  const syncOnlineGameState = (gameData, isMoveEvent = false) => {
    if (!gameData) return;
    if (typeof gameData.round2_window_start_ply === 'number') {
      round2WindowStartPlyRef.current = gameData.round2_window_start_ply;
    }
    if (typeof gameData.chat_unlock_count === 'number') {
      chatUnlockCountRef.current = gameData.chat_unlock_count;
    }
    if (gameData.captured_pieces) {
      setCapturedPieces(gameData.captured_pieces);
    }
    handleOnlineChatUnlock(gameData);

    if (gameData.moves && Array.isArray(gameData.moves)) {
      const currentHist = chess.history();
      if (currentHist.length !== gameData.moves.length || gameData.fen) {
        const isNewIncomingMove = currentHist.length < gameData.moves.length;
        chess.reset();
        gameData.moves.forEach((m) => {
          try {
            chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || 'q' });
          } catch (e) { }
        });
        if (gameData.fen && chess.fen() !== gameData.fen) {
          try {
            chess.load(gameData.fen);
          } catch (e) { }
        }
        const last = gameData.moves[gameData.moves.length - 1];
        if (last) {
          setLastMove({ from: last.slice(0, 2), to: last.slice(2, 4) });
          if ((isMoveEvent || isNewIncomingMove) && soundEnabled) {
            const verboseHist = chess.history({ verbose: true });
            const lastMoveObj = verboseHist[verboseHist.length - 1];
            playChessSound(lastMoveObj?.captured ? 'capture' : 'move');
          }
        }
        refreshBoard();
      } else {
        setHistory([...chess.history()]);
      }
    }
  };

  useEffect(() => {
    if (gameMode !== 'online' || !onlineGameId) return;

    let isSubscribed = true;
    let reconnectTimer = null;
    let pingInterval = null;
    let reconnectAttempts = 0;

    const connect = () => {
      if (!isSubscribed) return;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Route through window.location.host which Vite proxies, fallback safe
      const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
      const wsUrl = `${wsProto}//${window.location.host}/api/games/${onlineGameId}/ws${tokenParam}`;

      console.log('Connecting to online WebSocket:', wsUrl);
      const socket = new WebSocket(wsUrl);
      socketRef.current = socket;

      socket.onopen = () => {
        if (!isSubscribed) {
          try {
            socket.close(1000, 'Unmounted');
          } catch (e) {}
          return;
        }
        reconnectAttempts = 0;
        setOnlineConnected(true);
        setOnlineOpponentStatus('Live match arena connected');

        // Request latest state immediately to catch up on any moves played
        try {
          socket.send(JSON.stringify({ action: 'state' }));
        } catch (e) { }

        // Setup ping keepalive every 12 seconds
        if (pingInterval) clearInterval(pingInterval);
        pingInterval = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ action: 'ping' }));
          }
        }, 12000);
      };

      socket.onmessage = (event) => {
        if (!isSubscribed) return;
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'pong') return;

          if (data.type === 'connected' || data.type === 'state') {
            setOnlineConnected(true);
            setOnlineOpponentStatus('Arena synchronized');
            syncOnlineGameState(data.game, false);
          } else if (data.type === 'move') {
            syncOnlineGameState(data.game, true);
          } else if (data.type === 'resignation') {
            const isOpponentResign = data.resigning_player !== playerColor;
            const currentUserName = user?.username || user?.name || (playerColor === 'w' ? player1Name : player2Name) || 'You';
            const oppName = activeOnlineMatch?.opponentName || (playerColor === 'w' ? player2Name : player1Name) || 'Opponent';
            const resWinner = isOpponentResign ? currentUserName : oppName;
            const resTitle = isOpponentResign ? 'VICTORY! YOU WON!' : 'YOU LOST THE GAME';
            const resSubtitle = isOpponentResign
              ? `Opponent resigned the match. You claimed victory!`
              : `You resigned the match. Better luck next time!`;
            const ratingChange = isOpponentResign ? '+25' : '-25';
            const quote = isOpponentResign ? null : getRandomQuote();

            if (isOpponentResign) {
              try {
                confetti({ particleCount: 140, spread: 85, origin: { y: 0.55 } });
              } catch (e) { }
            }

            setGameOverModal({
              isOpen: true,
              winner: resWinner,
              winnerName: resWinner,
              title: resTitle,
              subtitle: resSubtitle,
              method: 'Resignation',
              isDraw: false,
              isUserWin: isOpponentResign,
              ratingChange,
              quote,
              moves: chess.history().length,
            });

            setGameStatus(isOpponentResign ? `Victory! Opponent Resigned` : `Resigned! Better Luck Next Time`);

            if (onGameOver) {
              onGameOver({
                result: isOpponentResign ? 'Won' : 'Lost',
                winnerName: resWinner,
                method: 'Resignation',
                moves: chess.history().length,
                ratingChange,
              });
            }
          } else if (data.type === 'disconnected') {
            setOnlineOpponentStatus('Opponent reconnecting...');
          } else if (data.type === 'cancelled') {
            setOnlineOpponentStatus('Match cancelled');
            setGameStatus('Match Cancelled');
            setGameOverModal({
              isOpen: true,
              winner: null,
              winnerName: 'Match Cancelled',
              title: 'ONLINE MATCH CANCELLED',
              subtitle: data.message || 'The online match was cancelled because a player changed the board or left the arena.',
              method: 'Match Cancelled',
              isDraw: false,
              isUserWin: false,
              moves: chess.history().length,
            });
            if (onOnlineMatchCancelled) {
              onOnlineMatchCancelled();
            }
          }
        } catch (err) {
          console.warn('WS Message error:', err);
        }
      };

      socket.onclose = (event) => {
        if (!isSubscribed) return;
        setOnlineConnected(false);
        if (event.code === 1000 || event.code === 1001) return;
        setOnlineOpponentStatus('Reconnecting to arena...');
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectAttempts++;
        if (reconnectAttempts <= 5) {
          reconnectTimer = setTimeout(() => {
            if (isSubscribed) {
              connect();
            }
          }, Math.min(1000 * Math.pow(1.5, reconnectAttempts), 5000));
        } else {
          setOnlineOpponentStatus('Connection lost. Please refresh.');
        }
      };

      socket.onerror = (err) => {
        if (!isSubscribed) return;
        console.warn('WS socket error:', err);
        setOnlineConnected(false);
      };
    };

    connect();

    return () => {
      isSubscribed = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingInterval) clearInterval(pingInterval);
      const currentSocket = socketRef.current;
      if (currentSocket) {
        currentSocket.onclose = null;
        currentSocket.onerror = null;
        if (currentSocket.readyState === WebSocket.OPEN) {
          try {
            currentSocket.close(1000, 'Unmounting');
          } catch (e) {}
        } else if (currentSocket.readyState === WebSocket.CONNECTING) {
          currentSocket.onopen = () => {
            try {
              currentSocket.close(1000, 'Unmounting');
            } catch (e) {}
          };
        }
        socketRef.current = null;
      }
    };
  }, [gameMode, onlineGameId, token]);

  // Resign match
  const handleResign = () => {
    if (gameOverModal.isOpen) return;

    let winnerTitle = 'YOU LOST THE GAME';
    let winnerName = '';
    let winnerSubtitle = 'You resigned the match. Better luck next time!';
    let isUserWin = false;
    let ratingChange = '-25';
    let quote = getRandomQuote();

    if (gameMode === 'computer') {
      winnerName = 'Computer';
      winnerSubtitle = 'You resigned. Better luck next time!';
    } else if (gameMode === 'online') {
      const oppName = activeOnlineMatch?.opponentName || (playerColor === 'w' ? player2Name : player1Name) || 'Opponent';
      winnerName = oppName;
      winnerSubtitle = `You resigned the match against ${oppName}. Better luck next time!`;

      // Notify server and opponent via WebSocket & HTTP fallback
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          action: 'resign',
          player: playerColor,
        }));
      }
      const effectiveGameId = onlineGameId || activeOnlineMatch?.gameId;
      if (effectiveGameId) {
        api.resignGame(effectiveGameId, playerColor).catch(() => {});
      }
    } else {
      const resigningColor = chess.turn();
      const opposingColor = resigningColor === 'w' ? 'b' : 'w';
      const p1 = player1Name || user?.username || user?.name || 'Player 1 (White)';
      const p2 = player2Name || 'Player 2 (Black)';
      const resigningPlayerName = resigningColor === 'w' ? p1 : p2;
      winnerName = opposingColor === 'w' ? p1 : p2;
      winnerTitle = `${winnerName.toUpperCase()} WINS!`;
      winnerSubtitle = `${resigningPlayerName} exited/resigned the match. ${winnerName} claims victory!`;
      isUserWin = true;
      ratingChange = '+25';
      quote = getRandomQuote();
      try {
        confetti({ particleCount: 110, spread: 80, origin: { y: 0.55 } });
      } catch (e) { }
    }

    setGameOverModal({
      isOpen: true,
      winner: winnerName,
      winnerName,
      title: winnerTitle,
      subtitle: winnerSubtitle,
      method: 'Resignation',
      isDraw: false,
      isUserWin,
      ratingChange,
      quote,
      moves: chess.history().length,
    });

    setGameStatus(isUserWin ? `Victory! ${winnerName} Wins` : `Resigned! Better Luck Next Time`);

    if (onGameOver) {
      onGameOver({
        result: isUserWin ? 'Won' : 'Lost',
        winnerName,
        method: 'Resignation',
        moves: chess.history().length,
        ratingChange,
      });
    }

    if (gameMode === 'computer') {
      try {
        sessionStorage.removeItem('cc_saved_computer_game');
        localStorage.removeItem('cc_saved_computer_game');
      } catch (e) {}
    }
  };

  // AI Move logic - Powered by Built-in Smart Minimax Engine (Alpha-Beta Pruning & PST)
  const makeAiMove = (currentChess = chess) => {
    // Strictly disable AI move if not in vs Computer mode!
    if (gameMode !== 'computer' || currentChess.isGameOver()) return;
    setIsAiThinking(true);

    if (aiTimeoutRef.current) clearTimeout(aiTimeoutRef.current);

    // Natural human-like thinking delay based on level
    const thinkDelay = aiDifficulty === 'master' ? 450 : aiDifficulty === 'intermediate' ? 350 : 250;

    aiTimeoutRef.current = setTimeout(() => {
      if (currentChess.isGameOver()) {
        setIsAiThinking(false);
        return;
      }

      // Calculate high-performance smart move matching beginner, intermediate, or master
      const bestMove = getSmartEngineMove(currentChess, aiDifficulty);

      if (bestMove) {
        const moveRes = currentChess.move({
          from: bestMove.from,
          to: bestMove.to,
          promotion: bestMove.promotion || 'q'
        });

        if (moveRes) {
          setLastMove({ from: moveRes.from, to: moveRes.to });
          if (soundEnabled) playChessSound(moveRes.captured ? 'capture' : 'move');
        }
      }

      refreshBoard();
      setIsAiThinking(false);
    }, thinkDelay);
  };

  // Side selection closes after each player has played 5 moves (5 full moves / 10 plies)
  const isSideSelectionClosed = Math.floor(history.length / 2) >= 5;

  // Reset Game with specific side
  const resetGame = (newSide = playerColor) => {
    if (aiTimeoutRef.current) {
      clearTimeout(aiTimeoutRef.current);
    }
    chess.reset();
    chatUnlockCountRef.current = 0;
    round1UnlockPlyRef.current = null;
    round2WindowStartPlyRef.current = null;
    try {
      sessionStorage.removeItem('cc_saved_computer_game');
      localStorage.removeItem('cc_saved_computer_game');
    } catch (e) {}
    chatUnlockHandledRef.current.clear();
    setSelectedSquare(null);
    setLegalMoves([]);
    setLastMove(null);
    setHintSquare(null);
    setHintCount(3);
    setIsAiThinking(false);
    setGameOverModal((prev) => ({ ...prev, isOpen: false }));
    setPlayerColor(newSide);
    refreshBoard();

    // If user selects Black in vs Computer mode, Computer (White) moves first!
    if (gameMode === 'computer' && newSide === 'b') {
      makeAiMove(chess);
    }
  };

  useImperativeHandle(ref, () => ({
    handleResign,
    resetGame,
  }));

  const handleRestartClick = () => {
    if (gameMode === 'online') {
      setOnlineCancelModalOpen(true);
      return;
    }
    resetGame(playerColor);
  };

  const handleConfirmOnlineRestartCancel = () => {
    setOnlineCancelModalOpen(false);
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      try {
        socketRef.current.send(JSON.stringify({
          action: 'cancel',
          reason: 'board_reset'
        }));
      } catch (e) { }
    }
    if (onOnlineMatchCancelled) {
      onOnlineMatchCancelled();
    }
    resetGame(playerColor);
  };

  // Switch Side handler
  const handleSelectSide = (side) => {
    setShowSideModal(false);
    if (gameMode === 'online') return; // Color is fixed for online match
    if (isSideSelectionClosed) return; // Locked after 5 moves each
    if (side !== playerColor || chess.history().length > 0) {
      resetGame(side);
    }
  };

  // Flip board view orientation
  const handleFlipBoard = () => {
    setPlayerColor((prev) => (prev === 'w' ? 'b' : 'w'));
  };

  // Whenever gameMode changes, reset cleanly
  useEffect(() => {
    if (prevGameModeRef.current !== gameMode) {
      prevGameModeRef.current = gameMode;
      resetGame(playerColor);
    }
    return () => {
      if (aiTimeoutRef.current) clearTimeout(aiTimeoutRef.current);
    };
  }, [gameMode]);

  // Undo Move
  const handleUndo = () => {
    if (gameMode === 'online') return; // Cannot undo during live online match
    if (chess.isGameOver() || isAiThinking) return;
    if (gameMode === 'computer') {
      // Undo both AI move and player move
      chess.undo();
      chess.undo();
    } else {
      chess.undo();
    }
    setSelectedSquare(null);
    setLegalMoves([]);
    setHintSquare(null);
    refreshBoard();
  };

  // Smart Tactical Hint generator - Evaluates the board with Grandmaster Minimax engine
  const handleGetHint = () => {
    if (gameMode === 'online') return; // Hints disabled in competitive online matches
    if (chess.isGameOver() || isAiThinking || hintCount <= 0) return;

    // Use our high-performance Minimax engine with Master depth to find the optimal tactical move
    const recommended = getSmartEngineMove(chess, 'master');
    if (!recommended) return;

    setHintSquare({ from: recommended.from, to: recommended.to });
    setHintCount((prev) => Math.max(0, prev - 1));

    // Clear hint after 4.5 seconds
    setTimeout(() => {
      setHintSquare(null);
    }, 4500);
  };

  // Handle Square Click
  const handleSquareClick = (squareNotation) => {
    // If computer mode and it's not the player's turn, ignore
    if (gameMode === 'computer' && chess.turn() !== playerColor) return;
    // If online mode and it's not the player's assigned turn, ignore
    if (gameMode === 'online' && chess.turn() !== playerColor) return;
    if (chess.isGameOver() || isAiThinking) return;

    // If square already selected, attempt move
    if (selectedSquare) {
      if (selectedSquare === squareNotation) {
        setSelectedSquare(null);
        setLegalMoves([]);
        return;
      }

      try {
        const move = chess.move({
          from: selectedSquare,
          to: squareNotation,
          promotion: 'q',
        });

        if (move) {
          if (soundEnabled) playChessSound(move.captured ? 'capture' : 'move');
          setLastMove({ from: move.from, to: move.to });
          setHintSquare(null);
          lastPlayerMoveRef.current = { from: move.from, to: move.to };

          // Request the accepted opponent's five-minute chat session only
          // after any real online capture.
          unlockChatAfterCapture(move);

          // Real-time Move Broadcast in Online Mode
          if (gameMode === 'online') {
            const toSquareNotation = move.to + (move.promotion || '');
            let sentViaWs = false;

            if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
              try {
                socketRef.current.send(JSON.stringify({
                  action: 'move',
                  from_square: move.from,
                  to_square: toSquareNotation,
                }));
                sentViaWs = true;
              } catch (e) {
                console.warn('WS move broadcast failed, using HTTP fallback:', e);
              }
            }

            // HTTP fallback to guarantee the move is never lost
            if (!sentViaWs && onlineGameId) {
              api.sendGameMove(onlineGameId, move.from, toSquareNotation)
                .catch((err) => console.warn('HTTP fallback error:', err));
            }
          }



          setSelectedSquare(null);
          setLegalMoves([]);
          refreshBoard();

          // If playing vs computer and game not over, trigger AI reply
          if (gameMode === 'computer' && !chess.isGameOver()) {
            makeAiMove();
          }
          return;
        }
      } catch (e) {
        // Illegal move attempt, fall through to re-select
      }
    }

    // Select piece
    const piece = chess.get(squareNotation);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(squareNotation);
      const moves = chess.moves({ square: squareNotation, verbose: true });
      setLegalMoves(moves.map((m) => m.to));
    } else {
      setSelectedSquare(null);
      setLegalMoves([]);
    }
  };

  // Ranks & Files depending on board orientation (White or Black)
  const isFlipped = playerColor === 'b';
  const ranks = isFlipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = isFlipped ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'] : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col lg:flex-row items-center lg:items-start justify-center gap-6 py-4">
      {/* ================= MAIN CHESS ARENA (Matches Image 2) ================= */}
      <div className="w-full max-w-[580px] flex flex-col items-center">

        {/* Top Header / Opponent Info Bar (Matches Image 2 top bar) */}
        <div className="w-full max-w-[500px] sm:max-w-[540px] md:max-w-[580px] mb-3 flex items-center justify-between px-3 py-2.5 rounded-2xl bg-gradient-to-r from-[#172033] via-[#0f172a] to-[#172033] border border-[#d4af37]/40 shadow-lg">
          {/* Left: Opponent Avatar & Level */}
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="w-10 h-10 rounded-full bg-[#1e293b] border-2 border-amber-400/90 flex items-center justify-center text-amber-300 font-bold shadow-[0_0_12px_rgba(245,158,11,0.4)] overflow-hidden">
                {gameMode === 'computer' ? (
                  <Bot className="w-5 h-5 text-amber-400" />
                ) : (
                  <User className="w-5 h-5 text-blue-400" />
                )}
              </div>
              <span className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#0f172a] ${gameMode === 'online'
                  ? (onlineConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500')
                  : 'bg-emerald-500'
                }`} />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] tracking-wider uppercase font-bold text-amber-400 font-mono flex items-center gap-1.5">
                  {gameMode === 'computer'
                    ? `LEVEL · ${aiDifficulty.toUpperCase()}`
                    : gameMode === 'online'
                      ? '● LIVE 1v1 OPPONENT'
                      : 'PLAY VS FRIEND'}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-extrabold text-white leading-tight">
                {gameMode === 'computer'
                  ? 'Computer'
                  : gameMode === 'online'
                    ? (playerColor === 'w' ? (player2Name || 'Opponent') : (player1Name || 'Opponent'))
                    : (player2Name || 'Friend')}
              </p>
            </div>
          </div>

          {/* Right: Opponent Side Badge, Captured Pieces & AI Thinking state */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Opponent's Captured Pieces (Pieces taken from player) */}
            {capturedPieces[playerColor === 'w' ? 'black' : 'white']?.length > 0 && (
              <div className="hidden sm:flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-slate-900/80 border border-slate-700/60" title="Pieces captured by opponent">
                <span className="text-[9px] text-slate-400 font-bold mr-0.5">Captures:</span>
                {capturedPieces[playerColor === 'w' ? 'black' : 'white'].map((p, idx) => (
                  <span key={idx} className="w-4 h-4 flex items-center justify-center">
                    <ChessPiece type={p} color={playerColor} className="w-3.5 h-3.5" />
                  </span>
                ))}
              </div>
            )}

            {isAiThinking ? (
              <span className="text-xs text-amber-400 font-semibold flex items-center gap-1.5 animate-pulse bg-amber-500/10 px-3 py-1 rounded-full border border-amber-500/30">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                Thinking...
              </span>
            ) : gameMode === 'online' ? (
              <span className="text-[11px] text-emerald-300 font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                {onlineConnected ? 'Live Synchronized' : 'Connecting Arena...'}
              </span>
            ) : (
              <span className="text-[11px] text-slate-300 font-medium px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700 flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${playerColor === 'w' ? 'bg-slate-900 border border-slate-600' : 'bg-amber-100'}`} />
                {playerColor === 'w' ? 'Black (Opponent)' : 'White (Opponent)'}
              </span>
            )}

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="p-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
              title={soundEnabled ? 'Mute Audio' : 'Unmute Audio'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-amber-400" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Dynamic Instruction & Move Guidance Bar (Controlled via Settings: With Instruction / Without Instruction) */}
        {showInstructions && (
          <div className="w-full max-w-[500px] sm:max-w-[540px] md:max-w-[580px] mb-2.5 px-3.5 py-2 rounded-2xl bg-[#0f172a]/95 border border-amber-500/40 text-xs shadow-md animate-fade-in flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 text-slate-200 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse flex-shrink-0" />
              <p className="text-[11px] leading-tight truncate sm:whitespace-normal">
                {chess.inCheck() ? (
                  <span className="text-rose-400 font-bold">
                    ⚠️ INSTRUCTION: Your King is in Check! Protect or move your King to safety.
                  </span>
                ) : selectedSquare ? (
                  <span>
                    <strong className="text-amber-300">Selected [{selectedSquare.toUpperCase()}]:</strong> Click any green circle to make a legal move, or click the piece again to cancel.
                  </span>
                ) : turn === playerColor ? (
                  <span>
                    <strong className="text-amber-300">Your Turn:</strong> Click any of your pieces to see highlighted legal moves.
                  </span>
                ) : (
                  <span>
                    <strong className="text-slate-400">Opponent's Turn:</strong> Waiting for opponent to complete their move...
                  </span>
                )}
              </p>
            </div>
            <span className="text-[9px] uppercase font-bold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/30 whitespace-nowrap flex-shrink-0">
              With Instructions
            </span>
          </div>
        )}

        {/* ================= 8x8 REALISTIC WOODEN / MARBLE CHESSBOARD ================= */}
        <div className="relative w-full max-w-[500px] sm:max-w-[540px] md:max-w-[580px] aspect-square p-2.5 sm:p-3.5 rounded-2xl bg-gradient-to-br from-[#3b2314] via-[#23150c] to-[#120a06] border-[3px] border-[#8a5d3b] shadow-[0_20px_50px_rgba(0,0,0,0.9),0_0_30px_rgba(212,175,55,0.2)]">
          {/* Coordinates Top File Labels */}
          <div className="absolute inset-x-2.5 sm:inset-x-3.5 top-0 grid grid-cols-8 text-[10px] font-bold text-[#c9a785] tracking-widest font-mono">
            {files.map((f) => (
              <span key={`top-${f}`} className="text-center">{f}</span>
            ))}
          </div>

          <div className="absolute inset-2.5 sm:inset-3.5 rounded-lg overflow-hidden border-2 border-[#1c120c] shadow-inner grid grid-cols-8 grid-rows-[repeat(8,minmax(0,1fr))]">
            {ranks.map((rank) => (
              files.map((file) => {
                  const square = `${file}${rank}`;
                  const colIdx = file.charCodeAt(0) - 97;
                  const rowIdx = 8 - rank;
                  const isLight = (colIdx + rowIdx) % 2 === 0;

                  const piece = chess.get(square);
                  const isSelected = selectedSquare === square;
                  const isLegalDestination = showInstructions && legalMoves.includes(square);
                  const isLastMove = lastMove && (lastMove.from === square || lastMove.to === square);
                  const isHint = hintSquare && (hintSquare.from === square || hintSquare.to === square);
                  const isKingInDanger = (kingInCheck === square);

                  return (
                    <div
                      key={square}
                      onClick={() => handleSquareClick(square)}
                      className={`min-w-0 min-h-0 flex items-center justify-center relative cursor-pointer select-none transition-all duration-150 ${isKingInDanger
                          ? 'bg-rose-600/80 ring-4 ring-rose-500 shadow-[0_0_30px_rgba(244,63,94,0.95)] animate-pulse z-20'
                          : isSelected
                            ? 'bg-amber-400/60 ring-2 ring-inset ring-amber-300'
                            : isHint
                              ? 'bg-yellow-400/50 animate-pulse ring-2 ring-yellow-400'
                              : isLastMove
                                ? isLight
                                  ? 'bg-[#edd998]'
                                  : 'bg-[#4a4e32]'
                                : isLight
                                  ? 'bg-[#ebd7b6] hover:bg-[#f3dfbf]'
                                  : 'bg-[#272b34] hover:bg-[#2e3440]'
                        }`}
                    >
                      {/* Left Rank Coordinate inside square */}
                      {file === files[0] && (
                        <span className={`absolute top-0.5 left-1 text-[9px] font-bold pointer-events-none font-mono ${isLight ? 'text-[#8c7456]' : 'text-[#64748b]'
                          }`}>
                          {rank}
                        </span>
                      )}

                      {/* Bottom File Coordinate inside square */}
                      {rank === ranks[ranks.length - 1] && (
                        <span className={`absolute bottom-0.5 right-1 text-[9px] font-bold pointer-events-none font-mono ${isLight ? 'text-[#8c7456]' : 'text-[#64748b]'
                          }`}>
                          {file}
                        </span>
                      )}

                      {/* King in Check Warning Icon */}
                      {isKingInDanger && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 border border-white flex items-center justify-center text-[9px] font-black text-white z-30 shadow-md animate-bounce">
                          !
                        </span>
                      )}

                      {/* Legal Move Marker */}
                      {isLegalDestination && (
                        <div
                          className={`absolute rounded-full pointer-events-none z-20 ${piece
                              ? 'w-full h-full border-4 border-amber-400/80 rounded-none shadow-[inset_0_0_12px_rgba(245,158,11,0.5)]'
                              : 'w-3.5 h-3.5 sm:w-4 sm:h-4 bg-amber-400/90 shadow-[0_0_10px_rgba(245,158,11,0.9)] ring-2 ring-black/40'
                            }`}
                        />
                      )}

                      {/* 3D Realistic Staunton Piece Component */}
                      {piece && (
                        <div className="w-full h-full p-0.5 sm:p-1 flex items-center justify-center z-10">
                          <ChessPiece
                            type={piece.type}
                            color={piece.color}
                            className="w-9 h-9 sm:w-12 sm:h-12 md:w-14 md:h-14 hover:scale-105"
                          />
                        </div>
                      )}
                    </div>
                  );
                })
            ))}
          </div>

          {/* Coordinates Bottom File Labels */}
          <div className="absolute inset-x-2.5 sm:inset-x-3.5 bottom-0 grid grid-cols-8 text-[10px] font-bold text-[#c9a785] tracking-widest font-mono">
            {files.map((f) => (
              <span key={`bot-${f}`} className="text-center">{f}</span>
            ))}
          </div>
        </div>

        {/* User Player Info Bar */}
        <div className="w-full max-w-[500px] sm:max-w-[540px] md:max-w-[580px] mt-3 flex items-center justify-between px-3 py-2 rounded-2xl bg-[#0b1220] border border-slate-800 shadow-md">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-400/60 flex items-center justify-center text-amber-300 font-bold text-xs">
              <User className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-white leading-none">
                {user?.username || user?.name || 'You'} ({playerColor === 'w' ? 'White' : 'Black'})
              </p>
              <p className="text-[10px] text-amber-400/90 font-mono mt-0.5">Rating: {user?.rating || 1200} ELO</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Player's Captured Pieces (Pieces taken from opponent) */}
            {capturedPieces[playerColor === 'w' ? 'white' : 'black']?.length > 0 && (
              <div className="hidden sm:flex items-center gap-0.5 px-2 py-0.5 rounded-lg bg-slate-900/80 border border-amber-500/30" title="Pieces captured by you">
                <span className="text-[9px] text-amber-300 font-bold mr-0.5">Captures:</span>
                {capturedPieces[playerColor === 'w' ? 'white' : 'black'].map((p, idx) => (
                  <span key={idx} className="w-4 h-4 flex items-center justify-center">
                    <ChessPiece type={p} color={playerColor === 'w' ? 'b' : 'w'} className="w-3.5 h-3.5" />
                  </span>
                ))}
              </div>
            )}

            <span
              className={`text-xs px-3 py-1 rounded-full font-bold flex items-center gap-1.5 ${turn === playerColor
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-[0_0_10px_rgba(245,158,11,0.25)]'
                  : 'bg-slate-800 text-slate-400'
                }`}
            >
              {turn === playerColor ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  Your Turn
                </>
              ) : (
                "Opponent's Turn"
              )}
            </span>
          </div>
        </div>

        {/* ================= 4 CIRCULAR ACTION BUTTONS (Matches Image 2 exactly) ================= */}
        <div className="w-full max-w-[500px] sm:max-w-[540px] md:max-w-[580px] mt-4 flex items-center justify-around gap-2 px-2">

          {/* Button 1: RESTART */}
          <button
            onClick={handleRestartClick}
            className="flex flex-col items-center gap-1 group focus:outline-none cursor-pointer"
            title={gameMode === 'online' ? 'Cancel & Restart Online Match' : 'Restart Match'}
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#b45309] via-[#78350f] to-[#451a03] p-[2px] shadow-[0_4px_12px_rgba(0,0,0,0.6)] group-hover:scale-105 transition-transform">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-[#d97706] to-[#92400e] border border-amber-300/60 flex items-center justify-center shadow-inner">
                <RotateCcw className="w-5 h-5 sm:w-6 sm:h-6 text-amber-100 group-hover:rotate-180 transition-transform duration-500" />
              </div>
            </div>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-amber-200">
              Restart
            </span>
          </button>

          {/* Button 2: PIECES / CHOOSE COLOR (White or Black) - Closes after 5 moves each */}
          <button
            onClick={() => {
              if (gameMode === 'online' || isSideSelectionClosed) return;
              setShowSideModal(true);
            }}
            disabled={gameMode === 'online' || isSideSelectionClosed}
            className={`flex flex-col items-center gap-1 group focus:outline-none ${gameMode === 'online' || isSideSelectionClosed ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
              }`}
            title={
              gameMode === 'online'
                ? 'Assigned side in online match'
                : isSideSelectionClosed
                  ? 'Option closed (Closed after 5 moves each)'
                  : 'Select Side (White / Black)'
            }
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#64748b] via-[#334155] to-[#1e293b] p-[2px] shadow-[0_4px_12px_rgba(0,0,0,0.6)] group-hover:scale-105 transition-transform">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-[#475569] to-[#1e293b] border border-slate-500/60 flex items-center justify-center shadow-inner relative">
                <Crown className="w-5 h-5 sm:w-6 sm:h-6 text-amber-300" />
                <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-[8px] font-black text-black uppercase">
                  {playerColor === 'w' ? 'W' : 'B'}
                </span>
              </div>
            </div>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-300 group-hover:text-amber-300">
              {isSideSelectionClosed ? 'Locked' : 'Pieces'}
            </span>
          </button>

          {/* Button 3: UNDO */}
          <button
            onClick={handleUndo}
            disabled={history.length === 0 || isAiThinking || gameMode === 'online'}
            className={`flex flex-col items-center gap-1 group focus:outline-none ${history.length === 0 || isAiThinking || gameMode === 'online' ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
              }`}
            title={gameMode === 'online' ? 'Undo not permitted in online match' : 'Undo Move'}
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#64748b] via-[#334155] to-[#1e293b] p-[2px] shadow-[0_4px_12px_rgba(0,0,0,0.6)] group-hover:scale-105 transition-transform">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-[#475569] to-[#1e293b] border border-slate-500/60 flex items-center justify-center shadow-inner">
                <Undo2 className="w-5 h-5 sm:w-6 sm:h-6 text-slate-200 group-hover:-translate-x-0.5 transition-transform" />
              </div>
            </div>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-slate-300 group-hover:text-amber-300">
              Undo
            </span>
          </button>

          {/* Button 4: HINT */}
          <button
            onClick={handleGetHint}
            disabled={isAiThinking || chess.isGameOver() || gameMode === 'online'}
            className={`flex flex-col items-center gap-1 group focus:outline-none relative ${gameMode === 'online' ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
              }`}
            title={gameMode === 'online' ? 'Hints disabled in online match' : 'Tactical Hint'}
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#b45309] via-[#78350f] to-[#451a03] p-[2px] shadow-[0_4px_12px_rgba(0,0,0,0.6)] group-hover:scale-105 transition-transform relative">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-[#d97706] to-[#92400e] border border-amber-300/60 flex items-center justify-center shadow-inner">
                <Lightbulb className="w-5 h-5 sm:w-6 sm:h-6 text-yellow-200 animate-pulse" />
              </div>
              {/* Red Badge matching Image 2 */}
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-600 rounded-full flex items-center justify-center text-[9px] font-bold text-white ring-2 ring-[#0f172a] shadow-md">
                {hintCount}
              </span>
            </div>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-amber-200">
              Hint
            </span>
          </button>

          {/* Button 5: RESIGN */}
          <button
            type="button"
            onClick={handleResign}
            disabled={gameOverModal.isOpen}
            className={`flex flex-col items-center gap-1 group focus:outline-none cursor-pointer ${
              gameOverModal.isOpen ? 'opacity-50 cursor-not-allowed pointer-events-none' : 'hover:scale-105 active:scale-95'
            }`}
            title="Resign Match"
          >
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-b from-[#881337] via-[#4c0519] to-[#27020d] p-[2px] shadow-[0_4px_12px_rgba(0,0,0,0.6)] group-hover:scale-105 transition-transform">
              <div className="w-full h-full rounded-full bg-gradient-to-b from-[#be123c] to-[#881337] border border-rose-400/60 flex items-center justify-center shadow-inner">
                <Flag className="w-5 h-5 sm:w-6 sm:h-6 text-rose-100" />
              </div>
            </div>
            <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-rose-300 group-hover:text-rose-200">
              Resign
            </span>
          </button>
        </div>
      </div>

      {/* ================= SIDEBAR: GAME STATUS, SIDE SWITCHER & MOVE LOG ================= */}
      <div className="w-full lg:w-80 bg-[#0c1424] border border-[#d4af37]/35 rounded-3xl p-5 shadow-2xl flex flex-col justify-between space-y-4">
        <div>
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              <span>Match Center</span>
            </h3>
            <span
              className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${gameStatus.includes('Checkmate')
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  : gameStatus.includes('Check')
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                }`}
            >
              {gameStatus}
            </span>
          </div>

          {/* User Side Selection Widget (Explicit User Request) */}
          {/* Side Selection in Match Center - Closes after 5 moves each */}
          {!isSideSelectionClosed ? (
            <div className="mt-4 p-3.5 rounded-2xl bg-[#070b14] border border-[#d4af37]/30 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Playing As:</span>
                <button
                  onClick={handleFlipBoard}
                  className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1 font-mono"
                >
                  <RotateCw className="w-3 h-3" /> Flip View
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => handleSelectSide('w')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${playerColor === 'w'
                      ? 'bg-gradient-to-r from-amber-200 to-amber-400 text-black shadow-lg shadow-amber-500/25 ring-2 ring-amber-300'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                >
                  <span>♔</span>
                  <span>White</span>
                </button>

                <button
                  onClick={() => handleSelectSide('b')}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${playerColor === 'b'
                      ? 'bg-gradient-to-r from-slate-800 to-slate-950 text-white border border-amber-400 shadow-lg shadow-amber-500/25 ring-2 ring-amber-400/80'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                >
                  <span>♚</span>
                  <span>Black</span>
                </button>
              </div>
              <p className="text-[10px] text-slate-400 text-center pt-0.5">
                {playerColor === 'w' ? 'You move first (White)' : 'Engine moves first (White), you respond as Black'}
              </p>
            </div>
          ) : (
            <div className="mt-4 p-2.5 rounded-2xl bg-[#070b14]/70 border border-slate-800 flex items-center justify-between text-xs text-slate-400 px-3.5">
              <span className="font-semibold flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Playing As: <strong className="text-white uppercase font-bold">{playerColor === 'w' ? '♔ White' : '♚ Black'}</strong>
              </span>
              <span className="text-[10px] text-slate-500 font-mono">(Option closed after 5 moves)</span>
            </div>
          )}

          {/* Move History List */}
          <div className="mt-4">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
              Move History
            </h4>
            <div className="h-44 overflow-y-auto pr-1 space-y-1 text-xs font-mono text-slate-300 scrollbar-thin">
              {history.length === 0 ? (
                <p className="text-slate-500 text-xs italic py-4 text-center">
                  Make your move to begin...
                </p>
              ) : (
                history
                  .reduce((rows, move, index) => {
                    if (index % 2 === 0) rows.push([move]);
                    else rows[rows.length - 1].push(move);
                    return rows;
                  }, [])
                  .map((pair, idx) => (
                    <div
                      key={idx}
                      className="flex justify-between py-1 px-2.5 rounded-lg hover:bg-slate-800/60 transition-colors"
                    >
                      <span className="text-slate-500 w-8">{idx + 1}.</span>
                      <span className="text-amber-200 font-bold w-16">{pair[0]}</span>
                      <span className="text-slate-300 w-16">{pair[1] || ''}</span>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>

        {/* Bottom Fast Action */}
        <div className="pt-3 border-t border-slate-800/80 flex items-center gap-2">
          <button
            type="button"
            onClick={() => resetGame(playerColor)}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={handleResign}
            disabled={gameOverModal.isOpen}
            className={`flex-1 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              gameOverModal.isOpen ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''
            }`}
          >
            <Flag className="w-3.5 h-3.5 text-rose-400" />
            <span>Resign</span>
          </button>
        </div>
      </div>

      {/* ================= MODAL: SELECT SIDE / COLOR (White or Black) ================= */}
      {showSideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="relative w-full max-w-sm rounded-3xl bg-[#0f172a] border-2 border-amber-400/80 p-6 shadow-2xl space-y-5 text-center">
            <button
              onClick={() => setShowSideModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-400/40 flex items-center justify-center text-amber-400 mx-auto shadow-[0_0_15px_rgba(245,158,11,0.3)]">
              <Crown className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-xl font-black text-white">Select Your Side</h3>
              <p className="text-xs text-slate-400 mt-1">
                Choose to play as White or Black against Stockfish Engine.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 py-2">
              {/* White Option */}
              <button
                onClick={() => handleSelectSide('w')}
                className={`p-4 rounded-2xl border-2 flex flex-col items-center gap-2 transition-all group ${playerColor === 'w'
                    ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                    : 'bg-[#1e293b]/70 border-slate-700 hover:border-amber-400/60'
                  }`}
              >
                <div className="w-12 h-12 flex items-center justify-center">
                  <ChessPiece type="k" color="w" className="w-10 h-10" />
                </div>
                <span className="font-extrabold text-sm text-white group-hover:text-amber-300">White</span>
                <span className="text-[10px] text-amber-300 font-semibold">Moves First</span>
              </button>

              {/* Black Option */}
              <button
                onClick={() => handleSelectSide('b')}
                className={`p-4 rounded-2xl border-2 flex flex-col items-center gap-2 transition-all group ${playerColor === 'b'
                    ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                    : 'bg-[#1e293b]/70 border-slate-700 hover:border-amber-400/60'
                  }`}
              >
                <div className="w-12 h-12 flex items-center justify-center">
                  <ChessPiece type="k" color="b" className="w-10 h-10" />
                </div>
                <span className="font-extrabold text-sm text-white group-hover:text-amber-300">Black</span>
                <span className="text-[10px] text-slate-400 font-semibold">Responds Second</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: GAME OVER ANNOUNCEMENT ================= */}
      {gameOverModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div
            className={`relative w-full max-w-md rounded-3xl p-6 sm:p-8 text-center space-y-5 shadow-2xl transition-all ${gameOverModal.isDraw
                ? 'bg-gradient-to-b from-[#131b2e] via-[#0f1728] to-[#0a0f1d] border-2 border-slate-600 shadow-[0_0_40px_rgba(148,163,184,0.2)]'
                : gameOverModal.isUserWin
                  ? 'bg-gradient-to-b from-[#0e1a30] via-[#0c1527] to-[#080d1a] border-2 border-amber-400 shadow-[0_0_50px_rgba(245,158,11,0.4)]'
                  : 'bg-gradient-to-b from-[#1f0f16] via-[#160b12] to-[#0a0508] border-2 border-rose-500/80 shadow-[0_0_50px_rgba(244,63,94,0.35)]'
              }`}
          >
            {/* Top Close Button (Review Board) */}
            <button
              onClick={() => setGameOverModal((prev) => ({ ...prev, isOpen: false }))}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
              title="Close and inspect final board"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Glowing Icon */}
            <div className="mx-auto flex items-center justify-center">
              {gameOverModal.isDraw ? (
                <div className="w-20 h-20 rounded-3xl bg-slate-800/80 border-2 border-slate-600 flex items-center justify-center shadow-lg">
                  <Award className="w-10 h-10 text-slate-300" />
                </div>
              ) : gameOverModal.isUserWin ? (
                <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-amber-400/25 to-amber-500/10 border-2 border-amber-400 flex items-center justify-center shadow-[0_0_35px_rgba(245,158,11,0.5)] animate-bounce">
                  <Trophy className="w-10 h-10 text-amber-300 fill-amber-400/30" />
                </div>
              ) : (
                <div className="w-20 h-20 rounded-3xl bg-rose-500/20 border-2 border-rose-500/70 flex items-center justify-center shadow-[0_0_35px_rgba(244,63,94,0.4)]">
                  <Frown className="w-10 h-10 text-rose-400" />
                </div>
              )}
            </div>

            {/* Title & Subtitle */}
            <div className="space-y-1">
              <h2
                className={`text-2xl sm:text-3xl font-black uppercase tracking-tight ${gameOverModal.isDraw
                    ? 'text-slate-200'
                    : gameOverModal.isUserWin
                      ? 'text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-amber-400 to-amber-100 drop-shadow-[0_0_15px_rgba(245,158,11,0.5)]'
                      : 'text-rose-400 drop-shadow-[0_0_15px_rgba(244,63,94,0.4)]'
                  }`}
              >
                {gameOverModal.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 font-medium leading-relaxed">
                {gameOverModal.subtitle}
              </p>
            </div>

            {/* Tactical Elo Rating Change Badge */}
            <div className="flex items-center justify-center">
              {gameOverModal.isDraw ? (
                <div className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-extrabold text-xs">
                  <span>+0 Tactical Elo</span>
                </div>
              ) : gameOverModal.isUserWin ? (
                <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500/20 to-amber-500/10 border-2 border-emerald-400/70 text-emerald-300 font-extrabold text-sm shadow-[0_0_20px_rgba(16,185,129,0.3)] animate-pulse">
                  <TrendingUp className="w-4 h-4 text-emerald-400 stroke-[2.5]" />
                  <span>+25 Tactical Elo (Career Updated)</span>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500/20 to-orange-500/10 border-2 border-rose-500/70 text-rose-300 font-extrabold text-sm shadow-[0_0_20px_rgba(244,63,94,0.3)]">
                  <TrendingDown className="w-4 h-4 text-rose-400 stroke-[2.5]" />
                  <span>-25 Tactical Elo (Career Deducted)</span>
                </div>
              )}
            </div>

            {/* Random Loser Motivational Quote */}
            {!gameOverModal.isUserWin && !gameOverModal.isDraw && gameOverModal.quote && (
              <div className="p-3.5 rounded-2xl bg-black/60 border border-amber-500/30 text-left space-y-1.5 shadow-inner">
                <div className="flex items-center gap-1.5 text-amber-400 text-[10px] font-black uppercase tracking-wider">
                  <Quote className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>Grandmaster Wisdom</span>
                </div>
                <p className="text-xs text-slate-200 italic leading-snug">
                  "{gameOverModal.quote.text}"
                </p>
                <p className="text-[10px] text-amber-400/90 font-bold text-right">
                  — {gameOverModal.quote.author}
                </p>
              </div>
            )}

            {/* Match Stats Pill Bar */}
            <div className="grid grid-cols-3 gap-2.5 p-3 rounded-2xl bg-black/40 border border-slate-800 text-center">
              <div>
                <span className="block text-[10px] text-slate-400 uppercase font-semibold">Winner</span>
                <span className="text-xs font-extrabold text-amber-300 truncate block">
                  {gameOverModal.winnerName}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400 uppercase font-semibold">Method</span>
                <span className="text-xs font-extrabold text-white truncate block">
                  {gameOverModal.method}
                </span>
              </div>
              <div>
                <span className="block text-[10px] text-slate-400 uppercase font-semibold">Moves</span>
                <span className="text-xs font-extrabold text-emerald-400 block">
                  {gameOverModal.moves}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              <button
                onClick={() => {
                  setGameOverModal((prev) => ({ ...prev, isOpen: false }));
                  resetGame(playerColor);
                }}
                className="w-full py-3 px-6 rounded-2xl bg-gradient-to-r from-[#e5a93c] via-[#f5b94e] to-[#e5a93c] hover:opacity-90 text-black font-extrabold text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-amber-500/25 transition-all cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again / Rematch</span>
              </button>

              <button
                onClick={() => setGameOverModal((prev) => ({ ...prev, isOpen: false }))}
                className="w-full py-2.5 px-4 rounded-2xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Review Board Position
              </button>

              {onNavigate && (
                <button
                  onClick={() => {
                    setGameOverModal((prev) => ({ ...prev, isOpen: false }));
                    onNavigate('home');
                  }}
                  className="text-xs text-slate-400 hover:text-amber-300 font-semibold pt-1 transition-colors cursor-pointer block mx-auto"
                >
                  Exit to Arena
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Online Match Restart / Cancellation Confirmation Modal */}
      {onlineCancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-3xl bg-[#0b1322] border-2 border-amber-500/60 p-6 shadow-[0_0_50px_rgba(245,158,11,0.3)] space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
              <RotateCcw className="w-6 h-6 animate-spin text-amber-400" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-lg font-black text-white">Restart Online Board?</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Restarting the board will immediately cancel your active online match with your opponent. Both players will leave the match arena. Are you sure you want to cancel the match?
              </p>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setOnlineCancelModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors cursor-pointer"
              >
                Keep Playing
              </button>

              <button
                type="button"
                onClick={handleConfirmOnlineRestartCancel}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white font-extrabold text-xs transition-colors shadow-md shadow-rose-500/30 cursor-pointer"
              >
                Cancel & Restart
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default ChessBoard;
