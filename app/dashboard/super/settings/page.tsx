'use client';

import { useState, useEffect } from 'react';
import {
  Container, Card, Title, Group, Text, Switch, NumberInput, Stack,
  Button, Alert, Divider, LoadingOverlay, Badge, SimpleGrid, MultiSelect, Modal, TextInput, Paper
} from '@mantine/core';
import {
  IconAlertTriangle, IconInfoCircle, IconSettings, IconForms, IconUpload,
} from '@tabler/icons-react';
import { useRouter } from 'next/navigation';

const EXTENSION_OPTIONS = [
  { value: 'pdf',  label: 'PDF (.pdf)' },
  { value: 'doc',  label: 'Word (.doc)' },
  { value: 'docx', label: 'Word (.docx)' },
  { value: 'xls',  label: 'Excel (.xls)' },
  { value: 'xlsx', label: 'Excel (.xlsx)' },
  { value: 'ppt',  label: 'PowerPoint (.ppt)' },
  { value: 'pptx', label: 'PowerPoint (.pptx)' },
  { value: 'txt',  label: 'Text (.txt)' },
  { value: 'csv',  label: 'CSV (.csv)' },
  { value: 'jpg',  label: 'JPEG (.jpg)' },
  { value: 'jpeg', label: 'JPEG (.jpeg)' },
  { value: 'png',  label: 'PNG (.png)' },
  { value: 'gif',  label: 'GIF (.gif)' },
  { value: 'webp', label: 'WebP (.webp)' },
];

interface Settings {
  // Login OTP
  loginTestingMode: boolean;
  loginOtpExpiryMin: number;
  loginOtpMaxAttempts: number;
  loginOtpResendCooldown: number;
  // FRF
  minAdvanceDaysRegular: number;
  minAdvanceDaysVIP: number;
  maxEventsPerDay: number;
  minRescheduleDays: number;
  enableVipMode: boolean;
  vipVisibleDepartments: string[];
  equipmentLendingDepartments: string[];
  manageAccessDepartments: string[];
  // IOM
  iomRushDeadlineDays: number;
  iomUrgentDeadlineDays: number;
  iomDraftsVisibleToAllStaff: boolean;
  // 🆕 File upload policies
  frfMaxFileSizeMB: number;
  frfMaxFilesPerUpload: number;
  frfAllowedExtensions: string[];
  frfPackupMaxFileSizeMB: number;
  frfPackupMaxFilesPerUpload: number;
  frfPackupAllowedExtensions: string[];
  iomMaxFileSizeMB: number;
  iomMaxFilesPerUpload: number;
  iomAllowedExtensions: string[];
}

interface CurrentUser {
  id: string;
  role: string;
  departmentCode: string;
  oic_start: string | null;
  oic_end: string | null;
}

interface SampleUser {
  id?: string;
  email?: string | null;
  employee_id?: string | null;
}

interface Warning {
  message: string;
  count: number;
  sample: SampleUser[];
}

function isHeadOrOIC(user: CurrentUser | null): boolean {
  if (!user) return false;
  const role = user.role?.toUpperCase();
  if (role === 'DEPARTMENTHEAD' || role === 'DEPARTMENT_HEAD') return true;
  if (user.oic_start && user.oic_end) {
    try {
      const now = new Date();
      const s = new Date(user.oic_start);
      const e = new Date(user.oic_end);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && now >= s && now <= e) return true;
    } catch {}
  }
  return false;
}

export default function SuperSettingsPage() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Login OTP save
  const [savingOtp, setSavingOtp] = useState(false);
  const [otpMessage, setOtpMessage] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpWarning, setOtpWarning] = useState<Warning | null>(null);

  // 🆕 Mode-switch confirmation modal
  const [confirmToggleOpened, setConfirmToggleOpened] = useState(false);
  const [pendingMode, setPendingMode] = useState<'PRODUCTION' | 'TESTING' | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [savingToggle, setSavingToggle] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  // FRF save
  const [savingFrf, setSavingFrf] = useState(false);
  const [frfMessage, setFrfMessage] = useState<string | null>(null);
  const [frfError, setFrfError] = useState<string | null>(null);

  // IOM save
  const [savingIom, setSavingIom] = useState(false);
  const [iomMessage, setIomMessage] = useState<string | null>(null);
  const [iomError, setIomError] = useState<string | null>(null);

  // 🆕 File upload save
  const [savingUpload, setSavingUpload] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [departmentOptions, setDepartmentOptions] = useState<{ value: string; label: string }[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const [settingsRes, meRes] = await Promise.all([
          fetch('/api/system/settings'),
          fetch('/api/auth/me'),
        ]);
        const settingsData = await settingsRes.json();
        const meData = await meRes.json();

        if (settingsData.success) setSettings(settingsData.data);
        if (meData.success) setCurrentUser(meData.data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    fetch('/api/department/get')
      .then(res => res.json())
      .then(data => {
        if (data?.success && Array.isArray(data.data)) {
          setDepartmentOptions(
            data.data
              .map((d: { code: string }) => ({ value: d.code, label: d.code }))
              .filter((d: { value: string }) => d.value)
          );
        }
      })
      .catch(err => console.error('Failed to load departments:', err));
  }, []);

  const isSuperUser = currentUser?.role === 'SuperUser';
  const isItoMainHeadOrOic =
    currentUser?.departmentCode === 'ITO-MAIN' && isHeadOrOIC(currentUser);
  const canManageFrf = isSuperUser || isItoMainHeadOrOic;
  const canManageLogin = isSuperUser;
  const canManageIom = isSuperUser;   // 🆕 IOM deadlines = SuperUser only

  // Access gate — redirect if neither permission
  useEffect(() => {
    if (loading) return;
    if (!canManageFrf && !canManageLogin && !canManageIom) router.replace('/unauthorized');
  }, [loading, canManageFrf, canManageLogin, canManageIom, router]);

    // 🆕 Toggle handlers — gate the mode switch behind type-to-confirm
  const openToggleConfirm = () => {
    if (!settings) return;
    const target = settings.loginTestingMode ? 'PRODUCTION' : 'TESTING';
    setPendingMode(target);
    setConfirmText('');
    setConfirmToggleOpened(true);
  };

  const closeToggleConfirm = () => {
    if (savingToggle) return; // 🆕 block close during in-flight save
    setConfirmToggleOpened(false);
    setPendingMode(null);
    setConfirmText('');
    setToggleError(null);
  };

  const handleConfirmToggle = async () => {
    if (!settings || !pendingMode || savingToggle) return;
    if (confirmText.trim().toUpperCase() !== pendingMode) return;

    const targetValue = pendingMode === 'TESTING';

    setSavingToggle(true);
    setToggleError(null);
    setOtpError(null);
    setOtpMessage(null);
    setOtpWarning(null);

    try {
      // 🆕 Persist immediately — send ONLY the toggle field
      const res = await fetch('/api/system/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginTestingMode: targetValue }),
      });
      const data = await res.json();

      if (!data.success) {
        setToggleError(data.message || 'Failed to save mode change');
        return;
      }

      // Success — reflect in local state + close modal
      setSettings(data.data);
      setOtpMessage(`Mode switched to ${pendingMode}. Persisted to database.`);
      if (data.warning) setOtpWarning(data.warning);

      setConfirmToggleOpened(false);
      setPendingMode(null);
      setConfirmText('');
    } catch (err) {
      console.error('Toggle save error:', err);
      setToggleError('Network error. Please try again.');
    } finally {
      setSavingToggle(false);
    }
  };


  const handleSaveOtp = async () => {
    if (!settings || !canManageLogin) return;
    setSavingOtp(true);
    setOtpError(null);
    setOtpMessage(null);
    setOtpWarning(null);
    try {
      const res = await fetch('/api/system/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // 🆕 Toggle saved separately on confirm — omit here
          loginOtpExpiryMin: settings.loginOtpExpiryMin,
          loginOtpMaxAttempts: settings.loginOtpMaxAttempts,
          loginOtpResendCooldown: settings.loginOtpResendCooldown,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setOtpError(data.message || 'Save failed');
        return;
      }
      setOtpMessage('OTP configuration saved');
      if (data.warning) setOtpWarning(data.warning);
      setSettings(data.data);
    } catch {
      setOtpError('Network error');
    } finally {
      setSavingOtp(false);
    }
  };

  const handleSaveFrf = async () => {
    if (!settings || !canManageFrf) return;
    setSavingFrf(true);
    setFrfError(null);
    setFrfMessage(null);
    try {
      const res = await fetch('/api/system/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minAdvanceDaysRegular: settings.minAdvanceDaysRegular,
          minAdvanceDaysVIP: settings.minAdvanceDaysVIP,
          maxEventsPerDay: settings.maxEventsPerDay,
          minRescheduleDays: settings.minRescheduleDays,
          enableVipMode: settings.enableVipMode,
          vipVisibleDepartments: settings.vipVisibleDepartments,
          equipmentLendingDepartments: settings.equipmentLendingDepartments,
          manageAccessDepartments: settings.manageAccessDepartments,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setFrfError(data.message || 'Save failed');
        return;
      }
      setFrfMessage('FRF settings saved');
      setSettings(data.data);
    } catch {
      setFrfError('Network error');
    } finally {
      setSavingFrf(false);
    }
  };

  const handleSaveIom = async () => {
    if (!settings || !canManageIom) return;
    setSavingIom(true);
    setIomError(null);
    setIomMessage(null);
    try {
      const res = await fetch('/api/system/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          iomRushDeadlineDays: settings.iomRushDeadlineDays,
          iomUrgentDeadlineDays: settings.iomUrgentDeadlineDays,
          iomDraftsVisibleToAllStaff: settings.iomDraftsVisibleToAllStaff,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setIomError(data.message || 'Save failed');
        return;
      }
      setIomMessage('IOM deadline settings saved');
      setSettings(data.data);
    } catch {
      setIomError('Network error');
    } finally {
      setSavingIom(false);
    }
  };

  const handleSaveUpload = async () => {
    if (!settings) return;
    setSavingUpload(true);
    setUploadError(null);
    setUploadMessage(null);
    try {
      const res = await fetch('/api/system/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          frfMaxFileSizeMB: settings.frfMaxFileSizeMB,
          frfMaxFilesPerUpload: settings.frfMaxFilesPerUpload,
          frfAllowedExtensions: settings.frfAllowedExtensions,
          frfPackupMaxFileSizeMB: settings.frfPackupMaxFileSizeMB,
          frfPackupMaxFilesPerUpload: settings.frfPackupMaxFilesPerUpload,
          frfPackupAllowedExtensions: settings.frfPackupAllowedExtensions,
          iomMaxFileSizeMB: settings.iomMaxFileSizeMB,
          iomMaxFilesPerUpload: settings.iomMaxFilesPerUpload,
          iomAllowedExtensions: settings.iomAllowedExtensions,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setUploadError(data.message || 'Save failed');
        return;
      }
      setUploadMessage('File upload policy saved');
      setSettings(data.data);
    } catch {
      setUploadError('Network error');
    } finally {
      setSavingUpload(false);
    }
  };



  if (loading) return <LoadingOverlay visible />;
  if (!settings) return <Alert color="red">Failed to load settings.</Alert>;
  if (!canManageFrf && !canManageLogin && !canManageIom) return null;

  return (
    <Container py="md" size="lg">
      <Card withBorder radius="lg" p="lg" shadow="sm">
        <Group mb="md" justify="space-between">
          <Title order={2}>
            <Group gap="xs">
              <IconSettings size={24} />
              System Settings
            </Group>
          </Title>
          <Button variant="light" onClick={() => router.back()}>Back</Button>
        </Group>

        <Text size="sm" c="dimmed" mb="lg">
          {isSuperUser
            ? 'Manage login OTP, FRF submission, and IOM deadline settings. Each section has its own save action.'
            : 'Manage FRF submission settings. Login OTP and IOM deadline settings are SuperUser-only.'}
        </Text>

        {/* ───────── Login OTP Section (SuperUser only) ───────── */}
        {canManageLogin && (
          <>
            <Card withBorder radius="md" p="md" mb="md">
              <Group mb="sm">
                <Text fw={700} size="lg">Login OTP &amp; Testing Mode</Text>
                <Badge color="blue" variant="filled">SuperUser only</Badge>
              </Group>

              {otpMessage && <Alert color="green" mb="md">{otpMessage}</Alert>}
              {otpError && (
                <Alert color="red" mb="md" icon={<IconAlertTriangle size={16} />}>
                  {otpError}
                </Alert>
              )}

              {otpWarning && (
                <Alert
                  color="yellow"
                  mb="md"
                  icon={<IconAlertTriangle size={16} />}
                  title="Testing mode disabled"
                >
                  <Text size="sm">{otpWarning.message}</Text>
                  {otpWarning.sample.length > 0 && (
                    <Text size="xs" mt={4} c="dimmed">
                      Sample: {otpWarning.sample.map((u) => u.email || u.employee_id).join(', ')}
                    </Text>
                  )}
                </Alert>
              )}

              <Group mb="sm">
                <Text fw={600}>Login Testing Mode</Text>
                <Badge color={settings.loginTestingMode ? 'yellow' : 'green'} variant="filled">
                  {settings.loginTestingMode ? 'TESTING' : 'PRODUCTION'}
                </Badge>
              </Group>
              <Switch
                label="Enable Testing Mode"
                description="When ON: non-email identifiers (employee IDs) can log in without OTP, and SuperUser/Admin skip OTP. When OFF: only @ncst.edu.ph emails can log in, and everyone (including SuperUser) requires OTP."
                checked={settings.loginTestingMode}
                onChange={() => openToggleConfirm()}
                size="md"
                mb="md"
              />
              {!settings.loginTestingMode && (
                <Alert color="green" icon={<IconInfoCircle size={16} />} mb="md">
                  <Text size="sm">
                    Production mode active. Non-email identifiers will be rejected. All email logins require OTP.
                  </Text>
                </Alert>
              )}
              {settings.loginTestingMode && (
                <Alert color="yellow" icon={<IconAlertTriangle size={16} />} mb="md">
                  <Text size="sm">
                    <b>Testing mode active.</b> Non-email identifiers and SuperUser/Admin can bypass OTP.
                    Remember to turn this OFF before production deployment.
                  </Text>
                </Alert>
              )}

              <Divider label="OTP Configuration" labelPosition="left" my="md" />
              <Stack gap="md">
                <NumberInput
                  label="OTP Expiry (minutes)"
                  description="How long a code remains valid after being sent."
                  value={settings.loginOtpExpiryMin}
                  onChange={(v) => setSettings({ ...settings, loginOtpExpiryMin: Number(v) || 10 })}
                  min={1}
                  max={60}
                />
                <NumberInput
                  label="Max OTP Attempts"
                  description="Wrong-code tries before the session is invalidated."
                  value={settings.loginOtpMaxAttempts}
                  onChange={(v) => setSettings({ ...settings, loginOtpMaxAttempts: Number(v) || 5 })}
                  min={1}
                  max={20}
                />
                <NumberInput
                  label="Resend Cooldown (seconds)"
                  description="How long a user must wait before requesting another code."
                  value={settings.loginOtpResendCooldown}
                  onChange={(v) => setSettings({ ...settings, loginOtpResendCooldown: Number(v) || 60 })}
                  min={10}
                  max={600}
                />
              </Stack>

              <Group justify="flex-end" mt="md" gap="sm">
                <Button onClick={handleSaveOtp} loading={savingOtp} color="blue">
                  Save OTP Configuration
                </Button>
              </Group>
              <Text size="xs" c="dimmed" ta="right" mt={6}>
                Mode toggle above saves automatically on confirm. These numeric fields require clicking <b>Save OTP Configuration</b>.
              </Text>
            </Card>

            <Divider my="xl" />
          </>
        )}

        {/* ───────── Forms > FRF Section (SuperUser OR ITO-MAIN Head/OIC) ───────── */}
        {canManageFrf && (
          <Card withBorder radius="md" p="md" mb="md">
            <Group mb="xs">
              <IconForms size={20} />
              <Text fw={700} size="lg">Forms &gt; FRF</Text>
              <Badge color="grape" variant="filled">Facility Reservation</Badge>
            </Group>
            <Text size="sm" c="dimmed" mb="md">
              Configure submission limits, VIP visibility, and manage-access per department.
            </Text>

            {frfMessage && <Alert color="green" mb="md">{frfMessage}</Alert>}
            {frfError && (
              <Alert color="red" mb="md" icon={<IconAlertTriangle size={16} />}>
                {frfError}
              </Alert>
            )}

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg" mb="md">
              <NumberInput
                label="Regular Request (Minimum Advance Days)"
                description="Standard events require this many days before the event date."
                value={settings.minAdvanceDaysRegular}
                onChange={(v) => setSettings({ ...settings, minAdvanceDaysRegular: Number(v) || 0 })}
                min={1}
                max={30}
                required
              />
              <NumberInput
                label="VIP/Tomorrow Request (Minimum Advance Days)"
                description="VIP events with special approval can have shorter notice."
                value={settings.minAdvanceDaysVIP}
                onChange={(v) => setSettings({ ...settings, minAdvanceDaysVIP: Number(v) || 0 })}
                min={0}
                max={7}
                required
              />
              <NumberInput
                label="Maximum Events Per Day"
                description="Global cap — applies across all branches. Read by both the schedule check and the submission validator."
                value={settings.maxEventsPerDay}
                onChange={(v) => setSettings({ ...settings, maxEventsPerDay: Number(v) || 1 })}
                min={1}
                max={5}
                required
              />
              <NumberInput
                label="Minimum Reschedule Days"
                description="How many days in advance are required when requesting a reschedule."
                value={settings.minRescheduleDays}
                onChange={(v) => setSettings({ ...settings, minRescheduleDays: Number(v) || 3 })}
                min={1}
                max={30}
                required
              />
            </SimpleGrid>

            <Divider label="VIP Mode" labelPosition="left" my="md" />
            <Switch
              label="Enable VIP Mode"
              description="When ON, departments in the list below (and SuperUser) can create VIP reservations. Turn OFF to hide VIP entirely."
              checked={settings.enableVipMode}
              onChange={(e) => setSettings({ ...settings, enableVipMode: e.currentTarget.checked })}
              size="md"
              mb="md"
            />
            <MultiSelect
              label="VIP-Visible Departments"
              description="Heads / OICs of these departments can see and use VIP mode. SuperUser always sees VIP."
              data={departmentOptions}
              value={settings.vipVisibleDepartments}
              onChange={(val) => setSettings({ ...settings, vipVisibleDepartments: val })}
              searchable
              clearable
              placeholder={departmentOptions.length === 0 ? 'No departments loaded' : 'Select departments'}
              disabled={departmentOptions.length === 0}
              comboboxProps={{ zIndex: 5000 }}
              mb="md"
            />

            <Divider label="Manage Access" labelPosition="left" my="md" />
            <Stack gap="md">
              <MultiSelect
                label="Equipment-Lending Departments"
                description="Depts that own/lend equipment. Their Head/OIC can (a) access /manage, and (b) create, edit, or delete ONLY their own dept's equipment."
                data={departmentOptions}
                value={settings.equipmentLendingDepartments}
                onChange={(val) => setSettings({ ...settings, equipmentLendingDepartments: val })}
                searchable
                clearable
                placeholder={departmentOptions.length === 0 ? 'No departments loaded' : 'Select departments'}
                disabled={departmentOptions.length === 0}
                comboboxProps={{ zIndex: 5000 }}
              />
              <MultiSelect
                label="Extra Manage-Access Departments"
                description="Depts that can access /manage but do NOT own equipment (e.g., advisory roles). Union with the lending list above."
                data={departmentOptions}
                value={settings.manageAccessDepartments}
                onChange={(val) => setSettings({ ...settings, manageAccessDepartments: val })}
                searchable
                clearable
                placeholder={departmentOptions.length === 0 ? 'No departments loaded' : 'Select departments'}
                disabled={departmentOptions.length === 0}
                comboboxProps={{ zIndex: 5000 }}
              />
            </Stack>

            <Group justify="flex-end" mt="xl">
              <Button onClick={handleSaveFrf} loading={savingFrf} color="blue">
                Save FRF Settings
              </Button>
            </Group>
          </Card>
        )}

        {/* ───────── Forms > IOM Section (SuperUser only) ───────── */}
        {canManageIom && (
          <Card withBorder radius="md" p="md" mb="md">
            <Group mb="xs">
              <IconForms size={20} />
              <Text fw={700} size="lg">Forms &gt; IOM</Text>
              <Badge color="teal" variant="filled">Memoranda</Badge>
              <Badge color="blue" variant="light">SuperUser only</Badge>
            </Group>
            <Text size="sm" c="dimmed" mb="md">
              Configure automatic deadline computation for high-priority memoranda.
              ROUTINE memos have no deadline. RUSH and URGENT memos get a deadline
              of <b>creation time + N days</b> based on the values below.
            </Text>

            {iomMessage && <Alert color="green" mb="md">{iomMessage}</Alert>}
            {iomError && (
              <Alert color="red" mb="md" icon={<IconAlertTriangle size={16} />}>
                {iomError}
              </Alert>
            )}

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg">
              <NumberInput
                label="RUSH Deadline (days)"
                description="RUSH memos: deadline = creation date + this many days. Typical: 3 days."
                value={settings.iomRushDeadlineDays}
                onChange={(v) =>
                  setSettings({ ...settings, iomRushDeadlineDays: Number(v) || 3 })
                }
                min={1}
                max={30}
                required
              />
              <NumberInput
                label="URGENT Deadline (days)"
                description="URGENT memos: deadline = creation date + this many days. Typical: 7 days."
                value={settings.iomUrgentDeadlineDays}
                onChange={(v) =>
                  setSettings({ ...settings, iomUrgentDeadlineDays: Number(v) || 7 })
                }
                min={1}
                max={60}
                required
              />
            </SimpleGrid>

            <Alert color="blue" icon={<IconInfoCircle size={16} />} mt="md">
              <Text size="sm">
                Changing these values affects <b>future</b> memos only. Existing memos keep their
                original <code>deadlineAt</code> — unless an admin manually updates them via DB.
              </Text>
            </Alert>

            <Divider label="Draft Visibility" labelPosition="left" my="md" />

            <Switch
              label="Show pending-approval memos to all staff in the department (SERVER SIDE-ONLY)"
              description="OFF (default): only the Department Head or active OIC can see FOR_APPROVAL memos submitted by their department peers. ON: every staff member in the same department can see pending-approval memos."
              checked={settings.iomDraftsVisibleToAllStaff}
              onChange={(e) =>
                setSettings({ ...settings, iomDraftsVisibleToAllStaff: e.currentTarget.checked })
              }
              size="md"
              mb="md"
            />

            <Alert color="yellow" icon={<IconAlertTriangle size={16} />}>
              <Text size="sm">
                <b>Security note:</b> turning this ON exposes pre-release drafts (complaints,
                recommendations, salary notes) to every staff member in the department. Only enable
                if your organization explicitly wants this transparency.
              </Text>
            </Alert>

            <Group justify="flex-end" mt="xl">
              <Button onClick={handleSaveIom} loading={savingIom} color="teal">
                Save IOM Settings
              </Button>
            </Group>
          </Card>
        )}

        {/* ───────── File Upload Policy (SuperUser only) ───────── */}
        {canManageLogin && (
          <Card withBorder radius="md" p="md" mb="md">
            <Group mb="xs">
              <IconUpload size={20} />
              <Text fw={700} size="lg">File Upload Policy</Text>
              <Badge color="blue" variant="filled">SuperUser only</Badge>
            </Group>
            <Text size="sm" c="dimmed" mb="md">
              Configure per-form file upload limits and allowed file types.
              Changes apply to <b>new</b> uploads only.
            </Text>

            {uploadMessage && <Alert color="green" mb="md">{uploadMessage}</Alert>}
            {uploadError && (
              <Alert color="red" mb="md" icon={<IconAlertTriangle size={16} />}>
                {uploadError}
              </Alert>
            )}

            {/* FRF — general attachments */}
            <Paper withBorder p="md" radius="md" mb="md">
              <Group mb="sm">
                <Badge color="grape" variant="filled">FRF Attachments</Badge>
                <Text size="xs" c="dimmed">General FRF uploads (permits, event programs, etc.)</Text>
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md" mb="sm">
                <NumberInput
                  label="Max File Size (MB)"
                  description="Per file limit."
                  value={settings.frfMaxFileSizeMB}
                  onChange={(v) => setSettings({ ...settings, frfMaxFileSizeMB: Number(v) || 10 })}
                  min={1} max={50} required
                />
                <NumberInput
                  label="Max Files per Upload"
                  description="How many files in one submission."
                  value={settings.frfMaxFilesPerUpload}
                  onChange={(v) => setSettings({ ...settings, frfMaxFilesPerUpload: Number(v) || 5 })}
                  min={1} max={20} required
                />
              </SimpleGrid>
              <MultiSelect
                label="Allowed File Types"
                description="Extensions allowed for upload."
                data={EXTENSION_OPTIONS}
                value={settings.frfAllowedExtensions}
                onChange={(val) => setSettings({ ...settings, frfAllowedExtensions: val })}
                searchable clearable
                placeholder="Select allowed extensions"
                comboboxProps={{ zIndex: 5000 }}
              />
            </Paper>

            {/* FRF — pack-up photos (images only) */}
            <Paper withBorder p="md" radius="md" mb="md">
              <Group mb="sm">
                <Badge color="teal" variant="filled">FRF Pack-Up Photos</Badge>
                <Text size="xs" c="dimmed">Image proof of pack-up (assigned staff uploads after event)</Text>
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md" mb="sm">
                <NumberInput
                  label="Max File Size (MB)"
                  value={settings.frfPackupMaxFileSizeMB}
                  onChange={(v) => setSettings({ ...settings, frfPackupMaxFileSizeMB: Number(v) || 5 })}
                  min={1} max={50} required
                />
                <NumberInput
                  label="Max Files per Upload"
                  value={settings.frfPackupMaxFilesPerUpload}
                  onChange={(v) => setSettings({ ...settings, frfPackupMaxFilesPerUpload: Number(v) || 10 })}
                  min={1} max={30} required
                />
              </SimpleGrid>
              <MultiSelect
                label="Allowed File Types"
                description="Recommended: jpg, jpeg, png, webp only (image proof)."
                data={EXTENSION_OPTIONS}
                value={settings.frfPackupAllowedExtensions}
                onChange={(val) => setSettings({ ...settings, frfPackupAllowedExtensions: val })}
                searchable clearable
                placeholder="Select allowed extensions"
                comboboxProps={{ zIndex: 5000 }}
              />
            </Paper>

            {/* IOM — attachments */}
            <Paper withBorder p="md" radius="md" mb="md">
              <Group mb="sm">
                <Badge color="cyan" variant="filled">IOM Attachments</Badge>
                <Text size="xs" c="dimmed">Memoranda attachments (reference docs, supporting files)</Text>
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md" mb="sm">
                <NumberInput
                  label="Max File Size (MB)"
                  value={settings.iomMaxFileSizeMB}
                  onChange={(v) => setSettings({ ...settings, iomMaxFileSizeMB: Number(v) || 10 })}
                  min={1} max={50} required
                />
                <NumberInput
                  label="Max Files per Upload"
                  value={settings.iomMaxFilesPerUpload}
                  onChange={(v) => setSettings({ ...settings, iomMaxFilesPerUpload: Number(v) || 5 })}
                  min={1} max={20} required
                />
              </SimpleGrid>
              <MultiSelect
                label="Allowed File Types"
                data={EXTENSION_OPTIONS}
                value={settings.iomAllowedExtensions}
                onChange={(val) => setSettings({ ...settings, iomAllowedExtensions: val })}
                searchable clearable
                placeholder="Select allowed extensions"
                comboboxProps={{ zIndex: 5000 }}
              />
            </Paper>

            <Alert color="blue" icon={<IconInfoCircle size={16} />} mb="md">
              <Text size="sm">
                Uploads are validated server-side. Files failing any rule are rejected
                before reaching blob storage. Existing files are not retroactively re-validated.
              </Text>
            </Alert>

            <Group justify="flex-end" mt="xl">
              <Button onClick={handleSaveUpload} loading={savingUpload} color="indigo">
                Save File Upload Policy
              </Button>
            </Group>
          </Card>
        )}

        {/* 🆕 Mode-switch confirmation modal */}
        <Modal
          opened={confirmToggleOpened}
          onClose={closeToggleConfirm}
          title={
            <Group gap="xs">
              <IconAlertTriangle
                size={20}
                color={pendingMode === 'PRODUCTION' ? 'red' : 'orange'}
              />
              <Text fw={700}>
                {pendingMode === 'PRODUCTION'
                  ? 'Switch to Production Mode?'
                  : 'Switch to Testing Mode?'}
              </Text>
            </Group>
          }
          centered
          size="md"
          closeOnClickOutside={false}
        >
          {pendingMode && (
            <Stack gap="md">
              <Alert
                color={pendingMode === 'PRODUCTION' ? 'red' : 'yellow'}
                icon={<IconAlertTriangle size={18} />}
                title={
                  pendingMode === 'PRODUCTION'
                    ? 'High-Risk Change'
                    : 'Security-Weakening Change'
                }
              >
                <Text size="sm">
                  {pendingMode === 'PRODUCTION'
                    ? 'Switching to production will lock out all users with non-email login identifiers and require OTP for everyone including SuperUsers and Admins.'
                    : 'Switching to testing weakens security. Non-email identifiers and SuperUser/Admin will be allowed to bypass OTP.'
                  }
                </Text>
              </Alert>

              <Text size="sm">
                {pendingMode === 'PRODUCTION'
                  ? 'This change will be saved immediately. All users with non-email identifiers will be locked out on their next login.'
                  : 'This change will be saved immediately. Remember to switch back before deploying to production.'}
              </Text>

              {/* 🆕 Inline error from failed save */}
              {toggleError && (
                <Alert
                  color="red"
                  icon={<IconAlertTriangle size={16} />}
                  title="Could not save"
                >
                  <Text size="sm">{toggleError}</Text>
                </Alert>
              )}

              <TextInput
                label={
                  <>
                    Type{' '}
                    <Text
                      component="span"
                      fw={700}
                      c={pendingMode === 'PRODUCTION' ? 'red' : 'orange'}
                    >
                      {pendingMode}
                    </Text>{' '}
                    to confirm
                  </>
                }
                placeholder={pendingMode}
                value={confirmText}
                onChange={(e) => setConfirmText(e.currentTarget.value)}
                autoFocus
                disabled={savingToggle}
                error={
                  confirmText.length > 0 &&
                  confirmText.trim().toUpperCase() !== pendingMode
                    ? `Type exactly "${pendingMode}" (case-insensitive)`
                    : undefined
                }
              />

              <Group justify="flex-end">
                <Button
                  variant="light"
                  onClick={closeToggleConfirm}
                  disabled={savingToggle}
                >
                  Cancel
                </Button>
                <Button
                  color={pendingMode === 'PRODUCTION' ? 'red' : 'yellow'}
                  onClick={handleConfirmToggle}
                  loading={savingToggle}
                  disabled={
                    confirmText.trim().toUpperCase() !== pendingMode || savingToggle
                  }
                  leftSection={!savingToggle && <IconAlertTriangle size={16} />}
                >
                  {savingToggle
                    ? 'Saving...'
                    : `Confirm — Switch to ${pendingMode}`}
                </Button>
              </Group>
            </Stack>
          )}
        </Modal>
      </Card>
    </Container>
  );
}