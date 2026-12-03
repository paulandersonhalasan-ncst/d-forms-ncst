"use client";

import { useState, useEffect, type FormEvent } from "react";
import {
  Anchor, Group, PasswordInput, TextInput, Button, Text, Stack, Alert,
  LoadingOverlay, Modal, PinInput,
} from '@mantine/core';
import { useRouter } from "next/navigation";
import { modals } from "@mantine/modals";
import { IconAlertCircle, IconCheck, IconLock, IconMail } from "@tabler/icons-react";
import '@mantine/core/styles.css';
import { ForgotPasswordModal } from "./components/forgotpasswordmodal";
import LandingFooter from "./components/landing-footer";

interface OtpState {
  tempToken: string;
  maskedEmail: string;
  expiryMin: number;
  resendCooldown: number;
  expiresAt: string;
}

export default function LoginPage() {
  const router = useRouter();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // ── OTP modal ──
  const [otpState, setOtpState] = useState<OtpState | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);

  const [forgotModalOpened, setForgotModalOpened] = useState(false);

  // Countdown timer for resend
  useEffect(() => {
    if (resendCountdown <= 0) return;
    const t = setInterval(() => setResendCountdown(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [resendCountdown]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        setLoading(false);

        // 🔒 Account locked (423) — permanent until admin unlock
        if (res.status === 423 || data.locked) {
          modals.openConfirmModal({
            title: "Account Locked",
            centered: true,
            closeOnClickOutside: false,
            withCloseButton: false,
            children: (
              <Stack gap="xs">
                <Text size="sm" fw={700} c="red.7">
                  Your account has been locked due to too many failed login attempts.
                </Text>
                <Text size="sm" c="dimmed">
                  Please contact your Department Head or the system administrator to unlock your account.
                </Text>
              </Stack>
            ),
            labels: { confirm: 'Close', cancel: 'Cancel' },
            confirmProps: { color: 'red' },
            cancelProps: { style: { display: 'none' } },
          });
          setIdentifier("");
          setPassword("");
          return;
        }

        // ⚠️ Warning — one more failed attempt will lock
        if (data.warning) {
          modals.openConfirmModal({
            title: "Warning — Account Almost Locked",
            centered: true,
            closeOnClickOutside: false,
            withCloseButton: false,
            children: (
              <Stack gap="xs">
                <Text size="sm" fw={700} c="orange.7">
                  You have {data.failedAttempts} failed login attempts. One more failed attempt will lock your account.
                </Text>
                <Text size="sm" c="dimmed">
                  If you&apos;ve forgotten your password, use &quot;Forgot your password?&quot; or contact your administrator now.
                </Text>
              </Stack>
            ),
            labels: { confirm: 'Try Again', cancel: 'Close' },
            confirmProps: { color: 'orange' },
            cancelProps: { variant: 'outline', color: 'gray' },
          });
          setPassword("");
          return;
        }

        setError(data.message || data.error || "Maling identifier o password. Pakisuri muli.");
        return;
      }

      // Requires OTP step
      if (data.requiresOtp) {
        setOtpState({
          tempToken: data.tempToken,
          maskedEmail: data.maskedEmail,
          expiryMin: data.expiryMin,
          resendCooldown: data.resendCooldown,
          expiresAt: data.expiresAt,
        });
        setOtpCode("");
        setOtpError("");
        setResendCountdown(data.resendCooldown || 60);
        setLoading(false);
        return;
      }

      // Direct success
      router.push("/dashboard/analytics");
    } catch (err) {
      console.error(err);
      setError("Connection error. Please try again later.");
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    if (!otpState) return;
    setOtpError("");
    if (!/^\d{6}$/.test(otpCode)) {
      setOtpError("Enter the 6-digit code from your email.");
      return;
    }
    setOtpLoading(true);
    try {
      const res = await fetch("/api/auth/login/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tempToken: otpState.tempToken, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setOtpError(data.message || "Verification failed");
        setOtpLoading(false);
        return;
      }
      setOtpState(null);
      setOtpLoading(false);
      router.push("/dashboard/analytics");
    } catch {
      setOtpError("Network error. Please try again.");
      setOtpLoading(false);
    }
  }

  async function handleResend() {
    if (!otpState || resendCountdown > 0) return;
    setOtpError("");
    setOtpLoading(true);
    try {
      const res = await fetch("/api/auth/login/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tempToken: otpState.tempToken }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setOtpError(data.message || "Resend failed");
        if (data.waitSec) setResendCountdown(data.waitSec);
        setOtpLoading(false);
        return;
      }
      setOtpState({
        tempToken: data.tempToken,
        maskedEmail: otpState.maskedEmail,
        expiryMin: data.expiryMin,
        resendCooldown: data.resendCooldown,
        expiresAt: data.expiresAt,
      });
      setOtpCode("");
      setResendCountdown(data.resendCooldown || 60);
      setOtpLoading(false);
    } catch {
      setOtpError("Network error. Please try again.");
      setOtpLoading(false);
    }
  }

  function cancelOtp() {
    setOtpState(null);
    setOtpCode("");
    setOtpError("");
    setResendCountdown(0);
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      backgroundImage: "url('/image.png')",
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    }}>
      <main style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '24px 16px' }}>
        <form
          onSubmit={handleSubmit}
          style={{
            position: 'relative',
            width: 360,
            padding: 24,
            borderRadius: 8,
            boxShadow: '0 2px 10px rgba(0,0,0,0.08)',
            background: 'var(--background)',
          }}
        >
          <LoadingOverlay visible={loading && !otpState} overlayProps={{ blur: 2 }} />

          <Stack gap="md">
            {error && (
              <Alert variant="light" color="red" title="Login Failed" icon={<IconAlertCircle size={16} />}>
                {error}
              </Alert>
            )}

            <div>
              <TextInput
                value={identifier}
                onChange={(e) => setIdentifier(e.currentTarget.value)}
                placeholder="Email or employee ID"
                variant="filled"
                leftSection={<IconMail size={16} />}
              />
              <Group justify="space-between" mb={5} mt="sm">
                <Text size="sm" fw={500} style={{ visibility: 'hidden' }}>Password</Text>
              </Group>
              <PasswordInput
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                leftSection={<IconLock size={16} />}
                variant="filled"
                required
              />
              <Anchor
                href="#"
                onClick={(e) => { e.preventDefault(); setForgotModalOpened(true); }}
                fw={500}
                fz="xs"
                mt={6}
                style={{ display: 'inline-block' }}
              >
                Forgot your password?
              </Anchor>
            </div>

            <Button
              variant="filled"
              style={{ width: '100%', padding: '5px' }}
              type="submit"
              loading={loading}
            >
              Login
            </Button>
          </Stack>
        </form>

        <ForgotPasswordModal
          opened={forgotModalOpened}
          onClose={() => setForgotModalOpened(false)}
        />
      </main>

      <LandingFooter />

      {/* ── OTP Modal ── */}
      <Modal
        opened={!!otpState}
        onClose={cancelOtp}
        title={
          <Group gap="xs">
            <IconLock size={18} />
            <Text fw={700}>Verify Your Login</Text>
          </Group>
        }
        centered
        closeOnClickOutside={false}
        closeOnEscape={false}
        withCloseButton={false}
        styles={{ inner: { paddingLeft: 'var(--sidebar-offset, 0)' } }}
      >
        {otpState && (
          <div style={{ position: 'relative' }}>
            <LoadingOverlay visible={otpLoading} overlayProps={{ blur: 2 }} />
            <Stack gap="md">
              <Alert icon={<IconMail size={16} />} color="blue" variant="light">
                We sent a 6-digit code to <b>{otpState.maskedEmail}</b>.
                Code expires in <b>{otpState.expiryMin} min</b>.
              </Alert>

              {otpError && (
                <Alert icon={<IconAlertCircle size={16} />} color="red">
                  {otpError}
                </Alert>
              )}

              <Stack align="center" gap="xs" my="sm">
                <PinInput
                  length={6}
                  size="lg"
                  type="number"
                  value={otpCode}
                  onChange={setOtpCode}
                  oneTimeCode
                  autoFocus
                  error={!!otpError}
                />
              </Stack>

              <Group justify="space-between">
                <Button
                  variant="subtle"
                  size="sm"
                  onClick={handleResend}
                  disabled={resendCountdown > 0 || otpLoading}
                >
                  {resendCountdown > 0 ? `Resend in ${resendCountdown}s` : 'Resend Code'}
                </Button>
                <Group gap="xs">
                  <Button variant="light" onClick={cancelOtp} disabled={otpLoading}>
                    Cancel
                  </Button>
                  <Button
                    onClick={handleVerifyOtp}
                    loading={otpLoading}
                    disabled={otpCode.length !== 6}
                    leftSection={<IconCheck size={16} />}
                  >
                    Verify & Sign In
                  </Button>
                </Group>
              </Group>
            </Stack>
          </div>
        )}
      </Modal>
    </div>
  );
}