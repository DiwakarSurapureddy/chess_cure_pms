import React, { useState, useEffect, useRef } from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Clock,
  RotateCcw,
} from 'lucide-react';
import api from '../services/api';

export default function ForgotPassword({ onNavigate }) {
  const [identifier, setIdentifier] = useState('');
  const [step, setStep] = useState('request'); // 'request' | 'otp' | 'success'
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [expirySeconds, setExpirySeconds] = useState(600);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const expiryTimerRef = useRef(null);
  const cooldownTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (expiryTimerRef.current) clearInterval(expiryTimerRef.current);
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    };
  }, []);

  const startTimers = () => {
    setExpirySeconds(600);
    if (expiryTimerRef.current) clearInterval(expiryTimerRef.current);
    expiryTimerRef.current = setInterval(() => {
      setExpirySeconds((prev) => {
        if (prev <= 1) {
          clearInterval(expiryTimerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    setCooldownSeconds(60);
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    cooldownTimerRef.current = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(cooldownTimerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    const target = identifier.trim();
    if (!target) {
      setError('Please enter your registered email or mobile number.');
      return;
    }

    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      const res = await api.sendOtp(target, 'password_reset');
      setInfoMessage(res?.message || `Recovery code sent to ${target}.`);
      startTimers();
      setStep('otp');
    } catch (err) {
      setError(err.message || 'Failed to send recovery OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (cooldownSeconds > 0 || isLoading) return;
    const target = identifier.trim();
    if (!target) return;

    setError('');
    setIsLoading(true);
    try {
      const res = await api.sendOtp(target, 'password_reset');
      setInfoMessage(res?.message || `New recovery code sent to ${target}.`);
      startTimers();
    } catch (err) {
      setError(err.message || 'Failed to resend recovery OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    const cleanOtp = otpCode.trim();
    if (cleanOtp.length < 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter.');
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      await api.resetPassword({
        identifier: identifier.trim(),
        otp: cleanOtp,
        newPassword,
      });
      setStep('success');
    } catch (err) {
      setError(err.message || 'Failed to reset password. Please check your OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center px-3 sm:px-4 py-14 sm:py-12 overflow-x-hidden">
      {/* ChessCure Logo fixed at TOP-LEFT corner */}
      <div
        onClick={() => onNavigate && onNavigate('login')}
        className="fixed top-6 left-6 sm:top-8 sm:left-8 z-50 flex items-center gap-3 select-none cursor-pointer group"
      >
        <div className="relative flex items-center justify-center">
          <img
            src="/chess_cure_logo.jpg"
            alt="ChessCure Logo"
            className="w-9 h-9 sm:w-10 sm:h-10 object-contain rounded-xl shadow-md border border-amber-500/30 group-hover:scale-105 transition-transform duration-300 drop-shadow-[0_0_10px_rgba(245,158,11,0.35)]"
          />
        </div>
        <div className="text-2xl font-bold tracking-tight text-white flex items-center">
          Chess<span className="text-[#e5a93c]">Cure</span>
        </div>
      </div>

      <div className="w-full max-w-md bg-[#0c1424]/90 border border-slate-800 rounded-3xl p-5 sm:p-8 shadow-2xl backdrop-blur-xl relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-32 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-transparent" />

        {step === 'request' && (
          <form onSubmit={handleRequestOtp} className="space-y-5">
            <div className="text-center space-y-2 mb-6">
              <h2 className="text-2xl font-extrabold text-white tracking-tight">Reset Password</h2>
              <p className="text-xs text-slate-400">
                Enter your registered email or mobile number to receive a recovery OTP.
              </p>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs text-center">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email or Mobile Number
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setError('');
                  }}
                  placeholder="grandmaster@chess.com or +91 9876543210"
                  className="w-full pl-10 pr-4 py-2.5 bg-[#080d17] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:border-amber-400"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-xl bg-[#e5a93c] hover:bg-[#f5b94e] text-black font-bold text-xs tracking-wide uppercase transition-all shadow-lg shadow-amber-500/20 active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 rounded-full border-2 border-black border-t-transparent animate-spin" />
                  <span>Sending OTP...</span>
                </>
              ) : (
                <>
                  <span>Send Recovery Code</span>
                  <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('login')}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-300 pt-2 block cursor-pointer"
            >
              ← Back to Login
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="text-center space-y-2 mb-4">
              <h2 className="text-2xl font-extrabold text-white tracking-tight">Verify & New Password</h2>
              <p className="text-xs text-slate-400">
                Enter the 6-digit OTP sent to <span className="text-amber-400 font-medium">{identifier.trim()}</span>
              </p>
            </div>

            {infoMessage && (
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs text-center">
                {infoMessage}
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs text-center">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                {expirySeconds > 0 ? `Expires in ${formatTimer(expirySeconds)}` : 'OTP Expired'}
              </span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={cooldownSeconds > 0 || isLoading}
                className="flex items-center gap-1 text-amber-400 hover:text-amber-300 disabled:text-slate-600 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                {cooldownSeconds > 0 ? `Resend in ${cooldownSeconds}s` : 'Resend OTP'}
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">6-Digit OTP Code</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, ''));
                    setError('');
                  }}
                  placeholder="Enter 6-digit OTP"
                  className="w-full pl-10 pr-4 py-2.5 bg-[#080d17] border border-slate-700/80 rounded-xl text-sm tracking-[0.25em] font-bold text-amber-300 placeholder-slate-600 placeholder:tracking-normal placeholder:font-normal focus:outline-none focus:border-amber-400"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">New Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-10 pr-10 py-2.5 bg-[#080d17] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:border-amber-400"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Confirm New Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="Re-enter new password"
                  className="w-full pl-10 pr-4 py-2.5 bg-[#080d17] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-600 focus:outline-none focus:border-amber-400"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || otpCode.length < 6}
              className="w-full py-3 rounded-xl bg-[#e5a93c] hover:bg-[#f5b94e] text-black font-bold text-xs tracking-wide uppercase transition-all shadow-lg shadow-amber-500/20 active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 rounded-full border-2 border-black border-t-transparent animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Verify OTP & Update Password</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setStep('request');
                setError('');
              }}
              className="w-full text-center text-xs text-slate-400 hover:text-slate-300 pt-1 block cursor-pointer"
            >
              ← Change Email / Number
            </button>
          </form>
        )}

        {step === 'success' && (
          <div className="text-center space-y-4 py-4">
            <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
            <h3 className="text-xl font-bold text-white">Password Updated!</h3>
            <p className="text-xs text-slate-400">
              Your password has been hashed and saved securely. You can now sign in with your new password.
            </p>
            <button
              onClick={() => onNavigate && onNavigate('login')}
              className="w-full py-3 rounded-xl bg-[#e5a93c] hover:bg-[#f5b94e] text-black font-bold text-xs uppercase cursor-pointer"
            >
              Go to Login
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
