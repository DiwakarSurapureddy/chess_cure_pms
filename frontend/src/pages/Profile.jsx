import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import {
  User,
  Mail,
  Phone,
  ShieldCheck,
  Trophy,
  Activity,
  Brain,
  Sparkles,
  Award,
  Calendar,
  ArrowLeft,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  Swords,
  Flame,
  LogIn,
  Settings,
  LogOut,
  Edit3,
  Check,
  X,
  Hash,
  Copy,
  Users,
  UserPlus,
  Search,
  Loader2
} from 'lucide-react';

export default function Profile({ onNavigate }) {
  const { 
    user, 
    token, 
    careerGames = [], 
    logout, 
    updateUserProfile,
    friendsList = [],
    sendFriendRequest,
    sendMatchChallenge,
    checkChallengeStatus,
    setActiveOnlineMatch,
  } = useAuth();

  const [dbStats, setDbStats] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editSkill, setEditSkill] = useState('intermediate');
  const [editStatus, setEditStatus] = useState({ error: '', loading: false });
  const [copiedGameId, setCopiedGameId] = useState(false);
  const [searchGameId, setSearchGameId] = useState('');
  const [searchedPlayer, setSearchedPlayer] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [friendActionLoading, setFriendActionLoading] = useState(false);
  const [friendRequestMsg, setFriendRequestMsg] = useState('');

  // Online Match Challenge State
  const [challengingFriend, setChallengingFriend] = useState(null);
  const [challengeGameId, setChallengeGameId] = useState(null);
  const [challengeStatus, setChallengeStatus] = useState(''); // 'sending' | 'waiting' | 'accepted' | 'declined' | 'error'
  const [challengeError, setChallengeError] = useState('');
  const challengePollRef = useRef(null);

  useEffect(() => {
    if (token) {
      api.getProfileStats(token)
        .then((res) => {
          if (res) setDbStats(res);
        })
        .catch(() => {});
    }
  }, [token, user]);

  const handleSearchFriend = async (e) => {
    e.preventDefault();
    if (!searchGameId || searchGameId.length !== 6) {
      setSearchError('Please enter a valid 6-digit Game ID (e.g. 100003)');
      return;
    }
    setSearchError('');
    setSearchLoading(true);
    try {
      const res = await api.getPlayerByGameId(searchGameId);
      if (res?.player) {
        setSearchedPlayer(res.player);
      } else {
        setSearchError(`Player with Game ID #${searchGameId} not found.`);
      }
    } catch (err) {
      setSearchError(err.message || 'Player not found.');
      setSearchedPlayer(null);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleAddFriend = async (friend) => {
    if (!friend?.playerId) return;
    setFriendActionLoading(true);
    setFriendRequestMsg('');
    try {
      const res = await sendFriendRequest(friend.playerId);
      setFriendRequestMsg(res.message || 'Friend request sent successfully!');
      setTimeout(() => setFriendRequestMsg(''), 4500);
    } catch (err) {
      setFriendRequestMsg(err.message || 'Failed to send request.');
      setTimeout(() => setFriendRequestMsg(''), 4500);
    } finally {
      setFriendActionLoading(false);
    }
  };

  useEffect(() => {
    return () => {
      if (challengePollRef.current) clearInterval(challengePollRef.current);
    };
  }, []);

  const handleChallengePlayer = async (player) => {
    if (!player?.playerId) return;
    setChallengingFriend(player);
    setChallengeStatus('sending');
    setChallengeError('');
    try {
      const res = await sendMatchChallenge(player.playerId);
      if (res?.success && res.gameId) {
        setChallengeGameId(res.gameId);
        setChallengeStatus('waiting');

        // Poll for acceptance every 1.5s
        if (challengePollRef.current) clearInterval(challengePollRef.current);
        challengePollRef.current = setInterval(async () => {
          try {
            const statusRes = await checkChallengeStatus(res.gameId);
            if (statusRes?.status === 'accepted') {
              clearInterval(challengePollRef.current);
              challengePollRef.current = null;
              setChallengeStatus('accepted');
              
              setActiveOnlineMatch({
                gameId: res.gameId,
                opponentId: player.id || player.playerId,
                opponentPlayerId: player.playerId || player.id,
                player1: user?.username || 'Player 1',
                player2: player.username || player.name,
                playerColor: 'w', // Challenger plays White
                opponentName: player.username || player.name,
              });

              setTimeout(() => {
                setChallengingFriend(null);
                if (onNavigate) onNavigate('play');
              }, 1200);
            } else if (statusRes?.status === 'declined') {
              clearInterval(challengePollRef.current);
              challengePollRef.current = null;
              setChallengeStatus('declined');
              setTimeout(() => {
                setChallengingFriend(null);
              }, 3000);
            }
          } catch (pollErr) {
            console.warn('Poll error:', pollErr);
          }
        }, 1500);
      } else {
        setChallengeError(res?.message || 'Failed to challenge friend.');
        setChallengeStatus('error');
      }
    } catch (err) {
      setChallengeError(err.message || 'Failed to challenge friend.');
      setChallengeStatus('error');
    }
  };

  const handleCancelChallenge = () => {
    if (challengePollRef.current) {
      clearInterval(challengePollRef.current);
      challengePollRef.current = null;
    }
    setChallengingFriend(null);
    setChallengeGameId(null);
    setChallengeStatus('');
  };

  const handleOpenEdit = () => {
    setEditUsername(user?.username || '');
    setEditPhone(user?.mobileNumber || user?.phone || '');
    setEditSkill(user?.skill || 'intermediate');
    setEditStatus({ error: '', loading: false });
    setIsEditing(true);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!editUsername.trim()) {
      setEditStatus({ error: 'Username cannot be empty', loading: false });
      return;
    }

    setEditStatus({ error: '', loading: true });
    try {
      await updateUserProfile({
        username: editUsername.trim(),
        mobileNumber: editPhone.trim(),
        skill: editSkill,
      });
      setIsEditing(false);
    } catch (err) {
      setEditStatus({ error: err.message || 'Failed to update profile.', loading: false });
    }
  };

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
          <User className="w-7 h-7" />
        </div>
        <h2 className="text-2xl font-bold text-white">Guest / Not Signed In</h2>
        <p className="text-xs text-slate-400">
          Sign in or create an account to track your career game history, clinical metrics, and global ratings.
        </p>
        <button
          onClick={() => onNavigate && onNavigate('login')}
          className="py-2.5 px-6 rounded-xl bg-[#e5a93c] hover:bg-[#f5b94e] text-black font-bold text-xs uppercase"
        >
          Sign In Now
        </button>
      </div>
    );
  }

  const username = user.username || user.name || 'Grandmaster Candidate';
  const email = user.email || user.identifier || 'player@chesscure.com';
  const phone = user.mobileNumber || user.phone || 'Not Provided';
  const rating = dbStats?.rating ?? user.rating ?? 1200;
  const skill = dbStats?.skill ?? user.skill ?? 'intermediate';
  const initial = username ? username[0].toUpperCase() : 'G';
  const playerId = dbStats?.playerId || user.playerId || '100001';

  // Synchronize stats strictly with real-time aggregated DB stats (all matches counted)
  const totalGames = dbStats?.totalGames ?? (Array.isArray(careerGames) ? careerGames.length : (user?.wins || 0) + (user?.losses || 0) + (user?.draws || 0));
  const winsCount = dbStats?.wins ?? (Array.isArray(careerGames) && careerGames.length > 0 ? careerGames.filter((g) => g.result?.toLowerCase() === 'won').length : (user?.wins ?? 0));
  const lossesCount = dbStats?.losses ?? (Array.isArray(careerGames) && careerGames.length > 0 ? careerGames.filter((g) => g.result?.toLowerCase() === 'lost').length : (user?.losses ?? 0));
  const drawsCount = dbStats?.draws ?? (Array.isArray(careerGames) && careerGames.length > 0 ? careerGames.filter((g) => ['draw', 'stalemate'].includes(g.result?.toLowerCase())).length : (user?.draws ?? 0));
  const winRate = totalGames > 0 ? Math.round((winsCount / totalGames) * 100) : 0;
  const lossRate = totalGames > 0 ? Math.round((lossesCount / totalGames) * 100) : 0;
  const drawRate = totalGames > 0 ? Math.round((drawsCount / totalGames) * 100) : 0;

  // Display only the last and latest 10 games played
  const displayedGames = Array.isArray(careerGames) ? careerGames.slice(0, 10) : [];

  return (
    <div className="relative min-h-[calc(100vh-80px)] py-6 sm:py-10 px-3 sm:px-6 lg:px-8 max-w-5xl mx-auto w-full animate-fade-in space-y-6 sm:space-y-8">
      {/* Top Navigation Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={() => onNavigate && onNavigate('home')}
          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer px-3 py-1.5 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
          <span>Back to Arena</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Edit Profile Button */}
          <button
            onClick={handleOpenEdit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 text-xs font-semibold text-amber-300 hover:text-white transition-colors cursor-pointer"
            title="Edit Profile"
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-400" />
            <span>Edit Profile</span>
          </button>

          {/* Settings Shortcut Button */}
          <button
            onClick={() => onNavigate && onNavigate('settings')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/70 border border-slate-800 hover:border-amber-500/50 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Open Platform Settings"
          >
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            <span>Settings</span>
          </button>

          {/* Sign Out Shortcut Button */}
          <button
            onClick={() => {
              logout();
              if (onNavigate) onNavigate('login');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-xs font-semibold text-rose-300 hover:text-rose-200 transition-colors cursor-pointer"
            title="Sign Out of Account"
          >
            <LogOut className="w-3.5 h-3.5 text-rose-400" />
            <span>Sign Out</span>
          </button>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Active PMS Clinical Account</span>
          </div>
        </div>
      </div>

      {/* Main Profile Header Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#0c1524] via-[#0f1b2e] to-[#0d1627] border border-amber-500/30 p-4 sm:p-8 shadow-2xl">
        <div className="absolute top-0 right-0 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />

        <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-start gap-6 text-center sm:text-left">
          {/* Avatar with Golden Aura */}
          <div className="relative group shrink-0">
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={username}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl object-cover border-2 border-amber-400 shadow-lg shadow-amber-500/20"
              />
            ) : (
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-gradient-to-tr from-amber-500 to-amber-300 p-1 shadow-[0_0_25px_rgba(229,169,60,0.35)] flex items-center justify-center">
                <div className="w-full h-full rounded-[22px] bg-[#0c1424] flex items-center justify-center text-amber-300 font-black text-4xl sm:text-5xl">
                  {initial}
                </div>
              </div>
            )}
            <div className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-amber-500 text-black flex items-center justify-center shadow-lg border-2 border-[#0c1424]">
              <Trophy className="w-4 h-4 fill-current" />
            </div>
          </div>

          {/* User Primary Info */}
          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {username}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold uppercase tracking-wider">
                {typeof skill === 'string' ? skill : 'Club Player'}
              </span>

              {/* Sequential 6-digit Game ID Badge */}
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r from-amber-500/20 via-amber-400/15 to-transparent border border-amber-400/50 text-amber-300 text-xs font-mono font-black shadow-sm">
                <Hash className="w-3.5 h-3.5 text-amber-400" />
                <span>Game ID: {playerId}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(playerId);
                    setCopiedGameId(true);
                    setTimeout(() => setCopiedGameId(false), 2000);
                  }}
                  className="ml-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title="Copy Game ID to clipboard"
                >
                  {copiedGameId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              {user.isGuest && (
                <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] text-slate-400 font-semibold">
                  Guest Mode (Local System)
                </span>
              )}
            </div>

            <p className="text-slate-400 text-sm max-w-xl">
              Competitive cognitive chess practitioner specializing in tactical pattern recognition, time latency reduction, and end-game calculation.
            </p>

            {/* Contact & Member Chips */}
            <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-4 text-xs text-slate-400">
              <div className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-amber-400" />
                <span>{email}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-amber-400" />
                <span>{phone}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-500">
                <Calendar className="w-3.5 h-3.5" />
                <span>Member since 2026</span>
              </div>
            </div>
          </div>

          {/* Rating Badge Card */}
          <div className="shrink-0 p-4 rounded-2xl bg-[#09101d]/90 border border-amber-500/30 text-center min-w-[140px] shadow-lg">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Tactical Elo
            </span>
            <span className="text-3xl font-black text-[#e5a93c] block mt-0.5">
              {rating}
            </span>
            <span className="text-[11px] text-emerald-400 font-semibold flex items-center justify-center gap-1 mt-1">
              <Sparkles className="w-3 h-3" />
              <span>Top 5% Acuity</span>
            </span>
          </div>
        </div>
      </div>

      {/* Career Metrics: Total Games, Wins, Losses, Draws (Replaced Cognitive Index, Tactics Solved, Blunder Avoidance, Record) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Total Games */}
        <div className="p-4 rounded-2xl bg-[#0c1424] border border-slate-800 space-y-1 hover:border-amber-500/40 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>Total Games</span>
            <Activity className="w-4 h-4 text-amber-400" />
          </div>
          <p className="text-2xl font-black text-white">{totalGames}</p>
          <p className="text-[11px] text-amber-400 font-medium">{winRate}% overall win rate</p>
        </div>

        {/* 2. Wins */}
        <div className="p-4 rounded-2xl bg-[#0c1424] border border-slate-800 space-y-1 hover:border-emerald-500/40 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>Wins</span>
            <Trophy className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-black text-emerald-400">{winsCount}</p>
          <p className="text-[11px] text-emerald-400 font-medium">Ranked & practice victories</p>
        </div>

        {/* 3. Losses / Loosers */}
        <div className="p-4 rounded-2xl bg-[#0c1424] border border-slate-800 space-y-1 hover:border-rose-500/40 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>Losses</span>
            <ArrowDownRight className="w-4 h-4 text-rose-400" />
          </div>
          <p className="text-2xl font-black text-rose-400">{lossesCount}</p>
          <p className="text-[11px] text-rose-400/90 font-medium">{lossRate}% defeat rate</p>
        </div>

        {/* 4. Draws */}
        <div className="p-4 rounded-2xl bg-[#0c1424] border border-slate-800 space-y-1 hover:border-amber-500/40 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs font-semibold">
            <span>Draws</span>
            <Award className="w-4 h-4 text-amber-300" />
          </div>
          <p className="text-2xl font-black text-amber-300">{drawsCount}</p>
          <p className="text-[11px] text-slate-400 font-medium">{drawRate}% stalemates</p>
        </div>
      </div>

      {/* Connect & Challenge Friend by Game ID */}
      <div className="rounded-3xl bg-gradient-to-r from-[#0c1524] via-[#0f1b2e] to-[#0c1524] border border-amber-500/30 p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-400" />
              <span>Connect & Challenge Friend by Game ID</span>
            </h3>
            <p className="text-xs text-slate-400">
              Enter any player's 6-digit Game ID (e.g. 100001, 100002, 100003) to search their profile, add as friend, or challenge them to a match.
            </p>
          </div>
        </div>

        <form onSubmit={handleSearchFriend} className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full">
            <Hash className="w-4 h-4 text-amber-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchGameId}
              onChange={(e) => setSearchGameId(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit Game ID (e.g. 100003)"
              className="w-full bg-[#080d17] border border-slate-700 focus:border-amber-400 rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white font-mono placeholder:text-slate-500 outline-none"
              maxLength={6}
            />
          </div>
          <button
            type="submit"
            disabled={searchLoading}
            className="w-full sm:w-auto px-6 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 text-black font-extrabold text-xs uppercase tracking-wider hover:opacity-90 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-amber-500/20"
          >
            {searchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>Find Player</span>
          </button>
        </form>

        {searchError && (
          <p className="text-xs text-rose-400 font-semibold">{searchError}</p>
        )}

        {searchedPlayer && (
          <div className="p-4 rounded-2xl bg-black/40 border border-amber-500/40 flex flex-col sm:flex-row items-center justify-between gap-4 animate-fade-in">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/50 flex items-center justify-center text-amber-300 font-black text-lg">
                {searchedPlayer.username ? searchedPlayer.username[0].toUpperCase() : 'P'}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-base font-extrabold text-white">{searchedPlayer.username}</h4>
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold">
                    #{searchedPlayer.playerId}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Rating: <strong className="text-amber-400">{searchedPlayer.rating}</strong> • {searchedPlayer.title} • {searchedPlayer.wins}W / {searchedPlayer.losses}L
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleAddFriend(searchedPlayer)}
                disabled={friendActionLoading || friendsList.some(f => f.playerId === searchedPlayer.playerId)}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 hover:text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {friendActionLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {friendsList.some(f => f.playerId === searchedPlayer.playerId)
                    ? 'Already Friends ✓'
                    : friendActionLoading
                    ? 'Sending...'
                    : 'Add Friend'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleChallengePlayer(searchedPlayer)}
                className="flex-1 sm:flex-initial px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 text-black font-extrabold text-xs uppercase tracking-wide hover:opacity-90 transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20"
              >
                <Swords className="w-3.5 h-3.5" />
                <span>Challenge to Game</span>
              </button>
            </div>
          </div>
        )}

        {friendRequestMsg && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center gap-2 animate-fade-in">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{friendRequestMsg}</span>
          </div>
        )}
      </div>

      {/* ================= ACCEPTED FRIENDS & NETWORK SECTION ================= */}
      <div className="rounded-3xl bg-[#0c1524] border border-amber-500/30 p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-amber-400" />
            <h3 className="text-lg font-bold text-white">My Friends</h3>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-xs font-bold border border-amber-500/30">
              {friendsList.length}
            </span>
          </div>
          <span className="text-xs text-slate-400">Accepted Friends</span>
        </div>

        {friendsList.length === 0 ? (
          <div className="p-6 rounded-2xl bg-black/30 border border-slate-800 text-center text-slate-400 text-xs">
            No friends added yet. Enter any player's 6-digit Game ID above and click &quot;Add Friend&quot; to send an invitation!
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {friendsList.map((friend) => (
              <div
                key={friend.id || friend.playerId}
                className="p-4 rounded-2xl bg-gradient-to-b from-[#0e192c] to-[#080d17] border border-slate-800 hover:border-amber-500/50 transition-all flex items-center justify-between gap-3 shadow-md"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300 font-bold text-sm">
                    {friend.username ? friend.username[0].toUpperCase() : 'F'}
                  </div>
                  <div>
                    {/* 1. Friend Name */}
                    <h4 className="text-sm font-extrabold text-white leading-tight">
                      {friend.username || friend.name}
                    </h4>
                    {/* 2. Game ID */}
                    <p className="text-[11px] text-amber-400 font-mono font-bold mt-0.5">
                      Game ID: #{friend.playerId}
                    </p>
                    {/* 3. Elo Rating */}
                    <p className="text-[11px] text-slate-400 font-semibold">
                      Elo Rating: <span className="text-slate-200 font-bold">{friend.rating || 1200}</span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleChallengePlayer(friend)}
                  disabled={challengeStatus === 'sending' || challengeStatus === 'waiting'}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-amber-300 hover:text-black font-bold text-xs border border-amber-500/40 transition-all flex items-center gap-1 cursor-pointer shrink-0"
                  title="Challenge Friend to Match"
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>{challengingFriend?.playerId === friend.playerId && challengeStatus === 'sending' ? 'Sending...' : 'Play'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Career Game History Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            Career Game History
          </h2>
          <span className="text-xs text-amber-400/90 font-mono">
            Showing latest {displayedGames.length} matches (Total: {totalGames})
          </span>
        </div>

        {displayedGames.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#0c1424] border border-slate-800 text-center text-slate-400 text-xs">
            No games played yet. Challenge the engine or players to build your career!
          </div>
        ) : (
          <div className="space-y-2.5">
            {displayedGames.map((game) => {
              const isWin = game.result === 'Won';
              const isLoss = game.result === 'Lost';
              const currentUserName = user?.username || user?.name || 'User';

              const isComputerMatch =
                game.mode?.toLowerCase().includes('computer') ||
                game.opponent?.toLowerCase().includes('stockfish') ||
                game.opponent?.toLowerCase().includes('computer');

              // In Career Game History:
              // For whichever account is viewing:
              // - If this user won: show "YOU WON" in green
              // - If this user lost: show "YOU LOST" in red
              // - If draw: show "DRAW"
              let matchTitle = game.opponent;
              let winnerStatus = isWin ? 'YOU WON' : isLoss ? 'YOU LOST' : 'DRAW';

              if (isComputerMatch) {
                matchTitle = `${currentUserName} vs Computer`;
              } else if (game.mode === 'Challenge Puzzle') {
                matchTitle = game.opponent;
                winnerStatus = 'SOLVED';
              } else if (game.opponent) {
                matchTitle = `${currentUserName} vs ${game.opponent}`;
              }

              return (
                <div
                  key={game.id}
                  className="p-4 rounded-2xl bg-[#0c1424]/80 border border-slate-800/80 hover:border-slate-700 transition-all flex items-center justify-between gap-4"
                >
                  {/* Opponent & Mode */}
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm ${
                        isWin
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : isLoss
                          ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                          : 'bg-slate-700/20 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {game.result.charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-white">{matchTitle}</h4>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                            isWin
                              ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                              : isLoss
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              : 'bg-slate-700/30 text-slate-400 border border-slate-700'
                          }`}
                        >
                          {winnerStatus}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {game.mode} • {game.method}
                      </p>
                    </div>
                  </div>

                  {/* Moves & Date */}
                  <div className="hidden sm:block text-right">
                    <p className="text-xs text-slate-300 font-medium">{game.moves} moves</p>
                    <p className="text-[10px] text-slate-500">{game.date}</p>
                  </div>

                  {/* Rating Change */}
                  <div className="text-right">
                    <span
                      className={`text-sm font-extrabold flex items-center justify-end gap-0.5 ${
                        isWin ? 'text-emerald-400' : isLoss ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      {isWin ? <ArrowUpRight className="w-4 h-4" /> : isLoss ? <ArrowDownRight className="w-4 h-4" /> : null}
                      {game.ratingChange}
                    </span>
                    <span className="text-[10px] text-slate-500 uppercase">Rating</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {isEditing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-md rounded-3xl bg-[#0e1728] border border-slate-700 p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-amber-400" />
                Edit Profile
              </h3>
              <button
                onClick={() => setIsEditing(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editStatus.error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
                {editStatus.error}
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Username</label>
                <input
                  type="text"
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  placeholder="Enter username"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Mobile Number</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-sm text-white outline-none"
                  placeholder="+1 555-019-2834"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Chess Skill Level</label>
                <select
                  value={editSkill}
                  onChange={(e) => setEditSkill(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-xl px-3 py-2 text-sm text-white outline-none cursor-pointer"
                >
                  <option value="beginner">Beginner (Rating &lt; 1000)</option>
                  <option value="intermediate">Club Player (Intermediate)</option>
                  <option value="advanced">Grandmaster Aspirant (Advanced)</option>
                  <option value="master">International Master / Master</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editStatus.loading}
                  className="py-2 px-5 rounded-xl bg-[#e5a93c] hover:bg-[#f5b94e] text-black font-bold text-xs uppercase cursor-pointer disabled:opacity-50"
                >
                  {editStatus.loading ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Match Challenge Waiting Modal */}
      {challengingFriend && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="relative w-full max-w-md rounded-3xl bg-[#0b1322] border-2 border-amber-500/50 p-6 shadow-[0_0_50px_rgba(245,158,11,0.25)] space-y-5 text-center">
            
            <button
              onClick={handleCancelChallenge}
              className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-xl hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Friend Avatar & Challenge Badge */}
            <div className="relative w-16 h-16 mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-black flex items-center justify-center text-xl font-black shadow-lg shadow-amber-500/30">
                {challengingFriend.username ? challengingFriend.username[0].toUpperCase() : 'F'}
              </div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-slate-900 border-2 border-amber-400 flex items-center justify-center text-amber-400">
                <Swords className="w-3.5 h-3.5 animate-pulse" />
              </div>
            </div>

            <div>
              <h3 className="text-xl font-black text-white flex items-center justify-center gap-2">
                <span>Challenge vs</span>
                <span className="text-amber-400">{challengingFriend.username || challengingFriend.name}</span>
              </h3>
              <p className="text-xs text-amber-300 font-mono mt-0.5">
                Game ID: #{challengingFriend.playerId} • Elo: {challengingFriend.rating || 1200}
              </p>
            </div>

            {/* Challenge Live Status Message */}
            <div className="p-4 rounded-2xl bg-[#070c16] border border-slate-800 space-y-2">
              {challengeStatus === 'sending' && (
                <div className="flex items-center justify-center gap-2 text-xs text-amber-300">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>Dispatching match challenge...</span>
                </div>
              )}

              {challengeStatus === 'waiting' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-center gap-2 text-xs text-emerald-400 font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span>Request Delivered!</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Waiting for <strong className="text-amber-300">{challengingFriend.username}</strong> to click <strong className="text-amber-400">"Accept & Play"</strong> in their notification bell...
                  </p>
                  <div className="flex justify-center pt-1">
                    <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
                  </div>
                </div>
              )}

              {challengeStatus === 'accepted' && (
                <div className="text-emerald-400 font-bold text-sm space-y-1 animate-in zoom-in-95">
                  <p>🎉 Challenge Accepted!</p>
                  <p className="text-xs text-slate-300 font-normal">Starting match... You play as White (♔).</p>
                </div>
              )}

              {challengeStatus === 'declined' && (
                <div className="text-rose-400 font-bold text-xs space-y-1">
                  <p>Match challenge was declined by opponent.</p>
                </div>
              )}

              {challengeStatus === 'error' && (
                <div className="text-rose-400 text-xs">
                  {challengeError || 'Failed to connect challenge.'}
                </div>
              )}
            </div>

            {challengeStatus !== 'accepted' && (
              <button
                type="button"
                onClick={handleCancelChallenge}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-colors"
              >
                Cancel Challenge
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
