// app/dashboard/forms/frf/components/RequestStepper.tsx
'use client';

import { useState, useEffect, useRef, JSX, useMemo, useCallback } from 'react';
import {
  Modal,
  Stepper,
  Button,
  Group,
  Stack,
  Radio,
  TextInput,
  NumberInput,
  Checkbox,
  Select,
  Textarea,
  FileInput,
  Alert,
  Text,
  Grid,
  Paper,
  SimpleGrid,
  Divider,
  Badge,
  Box,
  Card,
  ActionIcon,
  ScrollArea,
  PasswordInput,
  ThemeIcon,
  UnstyledButton,
  LoadingOverlay,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { FRFFormValues, Equipment, EventPlace, ReservationType, UserContext, DateEntry, FacilityReservation, isActiveHeadOrOIC, BotPreemptPreview, BotConflictEntry } from './types';
import {
  IconInfoCircle,
  IconCheck,
  IconCalendarEvent,
  IconDeviceFloppy,
  IconClock,
  IconPlus,
  IconTrash,
  IconLock,
  IconPhoto,
  IconFileTypePdf,
  IconFile,
  IconAlertCircle,
  IconRefresh,
} from '@tabler/icons-react';
import { DatePicker, TimeInput } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import { useDisclosure } from '@mantine/hooks';
import ITOAssignmentModal from './itoAssignmentModal';
import { ITOAssignment } from './types';
import { IconUserCheck, IconAlertTriangle } from '@tabler/icons-react';

// Helper to generate temporary ID
const generateId = (): string => Math.random().toString(36).substring(2, 9);

// Helpers for date formatting
const formatDateStr = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatTimeString = (date: Date): string => {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

const formatDateOnly = (dateVal: string | Date): string => {
  if (!dateVal) return 'N/A';
  const d = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
  return d.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
};

// Create a default date entry (with optional minDate)
const createDateEntry = (minDate?: Date): DateEntry => {
  const now = new Date();
  const today = minDate ? new Date(minDate) : new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const setup = new Date(today);
  setup.setHours(6, 0, 0, 0);
  const start = new Date(today);
  start.setHours(8, 0, 0, 0);
  const end = new Date(today);
  end.setHours(17, 0, 0, 0);
  const teardown = new Date(today);
  teardown.setHours(19, 0, 0, 0);

  return {
    id: generateId(),
    date: today,
    dateStr: formatDateStr(today),
    setupTime: setup,
    eventStart: start,
    eventEnd: end,
    teardownTime: teardown,
    setupTimeStr: '06:00',
    eventStartStr: '08:00',
    eventEndStr: '17:00',
    teardownTimeStr: '19:00',
    placeId: undefined,
    placeOther: '',
  };
};

interface RequestStepperProps {
  opened: boolean;
  onClose: () => void;
  places: EventPlace[];
  equipment: Equipment[];
  currentUser: UserContext | null;
  onSuccess: () => void;
  editData?: FacilityReservation | null;
  isEditing?: boolean;
  preemptedByRefId?: string | null;
  onResubmit?: (
    id: string,
    values: FRFFormValues,
    password: string,
    attachmentsToKeep: string[]
  ) => void;
  isRescheduleMode?: boolean;
  onReschedule?: (
    id: string,
    data: {
      dates: DateEntry[];
      reason: string;
      type?: ReservationType;
      eventName?: string;
      attendeesCount?: number;
      equipmentRequests?: { equipmentId: string; quantity: number }[];
      withCharge?: boolean;
      requestorNotes?: string;
      hasPhysicalActivity?: boolean;
      assignments?: ITOAssignment[];
    },
    password: string
  ) => void;
  isDraftMode?: boolean;   // 🆕 editing an existing DRAFT
  onSaveDraft?: (draftId: string | null, values: FRFFormValues, attachmentsToKeep: string[]) => Promise<void>;  // 🆕
}

export default function RequestStepper({
  opened,
  onClose,
  places,
  equipment,
  currentUser,
  onSuccess,
  editData,
  isEditing = false,
  onResubmit,
  isRescheduleMode = false,
  onReschedule,
  isDraftMode = false,
  onSaveDraft,
  preemptedByRefId
}: RequestStepperProps) {
  const isHeadOrOIC = isActiveHeadOrOIC(currentUser);
  const isMobile = useMediaQuery('(max-width: 768px)');

  // 🆕 Extract revision reason for prominent banner during resubmit
  const revisionInfo = useMemo(() => {
    if (!isEditing || !editData) return null;
    const rev = editData.approvals?.find(a => a.status === 'REVISION_REQUESTED');
    if (!rev) return null;
    return {
      reason: rev.revisionReason || rev.remarks || '(No reason provided)',
      dept: rev.departmentCode,
      performedBy: rev.performedBy
        ? `${rev.performedBy.fname} ${rev.performedBy.lname}`.trim()
        : null,
      performedAt: rev.performedAt || null,
    };
  }, [isEditing, editData]);

  const [hasUserInteraction, setHasUserInteraction] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [schedulingError, setSchedulingError] = useState<string | null>(null);
  const [settings, setSettings] = useState<{
    minAdvanceDaysRegular: number;
    minAdvanceDaysVIP: number;
    minRescheduleDays: number;
    enableVipMode?: boolean;
    vipVisibleDepartments?: string[];
    equipmentLendingDepartments?: string[];
  }>({
    minAdvanceDaysRegular: 7,
    minAdvanceDaysVIP: 1,
    minRescheduleDays: 3,
    enableVipMode: true,
    vipVisibleDepartments: ['PSMO/FMO', 'ITO', 'ITO-MAIN'],
    equipmentLendingDepartments: ['ITO-MAIN', 'PSMO/FMO', 'OP', 'CDO'],
  });

  const [allowVipVenues, setAllowVipVenues] = useState(false); // separate state
  const [minDatePreset, setMinDatePreset] = useState<'tomorrow' | 'sevenDays'>('sevenDays');

  const [itoAssignOpened, { open: openItoAssign, close: closeItoAssign }] = useDisclosure(false);

  // 🆕 BOT preemption preview state
  const [botPreviewOpened, { open: openBotPreview, close: closeBotPreview }] = useDisclosure(false);
  const [botPreview, setBotPreview] = useState<BotPreemptPreview | null>(null);
  const [selectedPickIds, setSelectedPickIds] = useState<string[]>([]);
  const [pendingSubmitValues, setPendingSubmitValues] = useState<FRFFormValues | null>(null);

  const [assignments, setAssignments] = useState<ITOAssignment[]>(() => {
    if (editData?.assignments?.length) {
      return editData.assignments.map(a => ({
        userId: a.userId,
        dutyStart: new Date(a.dutyStart),
        dutyEnd: new Date(a.dutyEnd),
        dutyType: a.dutyType,
        notes: a.notes,
        isOvertime: a.isOvertime,
      }));
    }
    return [];
  });

  // 🆕 Filter places by VIP mode
  // VIP places only appear when the VIP radio ("tomorrow") is selected.
  const availablePlaces = useMemo(() => {
    const isVipMode = minDatePreset === 'tomorrow';
    return places.filter((p) => {
      if (p.category === 'VIP') return isVipMode;
      return true;
    });
  }, [places, minDatePreset]);

  const [hoveredAttachment, setHoveredAttachment] = useState<number | null>(null);
  const autoCheckedPlacesRef = useRef<Set<string>>(new Set());

  // --- Min date logic (moved up before useMemo) ---
  const getMinDate = useCallback((): Date => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // 🆕 Reschedule mode: anchor on ORIGINAL event date + minRescheduleDays,
    //    with `today` as a sanity floor (Option 2).
    if (isRescheduleMode && editData?.dates?.length) {
      const originalEarliest = editData.dates.reduce((earliest, d) => {
        const dt = new Date(d.date);
        dt.setHours(0, 0, 0, 0);
        return dt < earliest ? dt : earliest;
      }, new Date(8640000000000000));

      const anchored = new Date(originalEarliest);
      anchored.setDate(originalEarliest.getDate() + settings.minRescheduleDays);

      // Option 2: whichever is LATER — the anchored date or today
      return anchored > today ? anchored : today;
    }

    const daysToAdd = minDatePreset === 'tomorrow'
      ? settings.minAdvanceDaysVIP
      : settings.minAdvanceDaysRegular;

    const minDate = new Date(today);
    minDate.setDate(today.getDate() + daysToAdd);
    return minDate;
  }, [settings, minDatePreset, isRescheduleMode, editData]);

  // --- Compute initial values based on props ---
  const getInitialFormValues = useMemo((): FRFFormValues => {
    if ((isEditing || isRescheduleMode || isDraftMode) && editData) {
      const dateEntries: DateEntry[] = editData.dates.map((d) => {
        const dateObj = new Date(d.date);
        const setupTime = new Date(d.setupTime);
        const eventStart = new Date(d.eventStart);
        const eventEnd = new Date(d.eventEnd);
        const teardownTime = new Date(d.teardownTime);

        return {
          id: generateId(),
          date: dateObj,
          dateStr: formatDateStr(dateObj),
          setupTime,
          eventStart,
          eventEnd,
          teardownTime,
          setupTimeStr: formatTimeString(setupTime),
          eventStartStr: formatTimeString(eventStart),
          eventEndStr: formatTimeString(eventEnd),
          teardownTimeStr: formatTimeString(teardownTime),
          placeId: d.placeId || undefined,
          placeOther: d.placeOther || '',
        };
      });

      return {
        type: editData.type,
        eventName: editData.eventName || '',
        dates: dateEntries,
        attendeesCount: editData.attendeesCount,
        usageHours: editData.usageHours || undefined,
        withCharge: editData.withCharge || false,
        equipmentRequests: editData.equipmentRequests.map((eq) => ({
          equipmentId: eq.equipmentId,
          quantity: eq.quantityRequested,
        })),
        requestorNotes: editData.requestorNotes || '',
        attachments: [],
        isVenueOnly: editData.isVenueOnly || false,
        hasPhysicalActivity: editData.hasPhysicalActivity || false,
      };
    }

    // New reservation: use min date for the first entry
    const minDate = getMinDate();
    const initialEntry = createDateEntry(minDate);

    return {
      eventName: '',
      type: 'EMPLOYEE_ONLY' as ReservationType,
      dates: [initialEntry],
      attendeesCount: 1,
      usageHours: undefined,
      withCharge: false,
      equipmentRequests: [],
      attachments: [],
      requestorNotes: '',
      isVenueOnly: false,
      hasPhysicalActivity: false,
    };
  }, [isEditing, isRescheduleMode, editData, getMinDate]);

  // --- Initial attachments to keep ---
  const initialAttachmentsToKeep = useMemo(() => {
    return (isEditing || isRescheduleMode || isDraftMode) && editData
      ? editData.attachments || []
      : [];
  }, [isEditing, isRescheduleMode, isDraftMode, editData]);

  // --- State for attachments to keep (user can modify) ---
  const [attachmentsToKeep, setAttachmentsToKeep] = useState<string[]>(initialAttachmentsToKeep);

  // Store original values for change detection (reschedule)
  const originalValuesRef = useRef<FRFFormValues | null>(null);

  // Use useEffect for side effects like fetching settings
  useEffect(() => {
    if (opened) {
      fetch('/api/system/settings')
        .then(res => res.json())
        .then(data => {
          if (data.success) {
            setSettings(data.data);
            if (data.data.enableVipMode === false) {
              setMinDatePreset('sevenDays');
            }
          }
        })
        .catch(console.error);

      // 🆕 Reset auto-check tracking on modal open
      autoCheckedPlacesRef.current = new Set();
    }
  }, [opened]);

  
  // --- Form hook ---
  const form = useForm<FRFFormValues>({
    initialValues: getInitialFormValues,
    validate: {
      dates: (value) => {
        if (!value || value.length === 0) {
          return 'At least one date is required';
        }
        for (const entry of value) {
          if (!entry.date || !entry.setupTime || !entry.eventStart || !entry.eventEnd || !entry.teardownTime) {
            return 'All date fields are required';
          }
          const setupMs = entry.setupTime.getTime();
          const startMs = entry.eventStart.getTime();
          if (setupMs + 3600000 > startMs) {
            return 'Starting time must be at least 1 hour before Actual Time Start';
          }
          if (entry.eventEnd.getTime() > entry.teardownTime.getTime()) {
            return 'Time End must be before or equal to Actual Time End';
          }
          const hasVenue = !!entry.placeId || (!!entry.placeOther && entry.placeOther.trim() !== '');
          if (!hasVenue) {
            return 'Please select or specify a venue for every date';
          }
        }
        return null;
      },
      eventName: (value) => (!value || value.trim() === '' ? 'Event name is required' : null),
      attendeesCount: (value, values) => {
        if (value < 0) return 'Number of attendees cannot be negative';
        // Check if any date uses "Multi-Purpose Hall 2/F"
        const hasMpHall = values.dates.some(d => {
          const place = places.find(p => p.id === d.placeId);
          const name = place?.name || d.placeOther || '';
          return name.trim() === 'Multi-Purpose Hall 2/F';
        });
        if (hasMpHall && value > 200) {
          return 'Multi-Purpose Hall 2/F has a maximum capacity of 200 attendees.';
        }
        return null;
      },
      requestorNotes: (value) =>
        !value || value.trim() === '' ? 'Requestor Notes are required' : null,
      attachments: (value) => {
        if (isRescheduleMode) {
          return null;
        }
        const totalAttachments = attachmentsToKeep.length + (value?.length || 0);
        if (totalAttachments === 0) {
          return 'Please upload at least one attachment or keep an existing file.';
        }
        return null;
      },
    }
  });

  const isItoHeadFlow = currentUser?.departmentCode === 'ITO-MAIN' && isHeadOrOIC;
  const requiresAssignments =
    isItoHeadFlow && !form.values.isVenueOnly && !isRescheduleMode;

  // --- Helper to detect changes ---
  const hasChanges = useCallback((): boolean => {
    if (!originalValuesRef.current) return false;
    const current = form.values;
    const original = originalValuesRef.current;

    // Compare simple fields
    if (current.type !== original.type) return true;
    if (current.eventName !== original.eventName) return true;
    if (current.attendeesCount !== original.attendeesCount) return true;
    if (current.usageHours !== original.usageHours) return true;
    if (current.withCharge !== original.withCharge) return true;
    if (current.requestorNotes !== original.requestorNotes) return true;
    if (current.isVenueOnly !== original.isVenueOnly) return true;
    if (!!current.hasPhysicalActivity !== !!original.hasPhysicalActivity) return true;

    // Compare equipment requests
    if (current.equipmentRequests.length !== original.equipmentRequests.length) return true;
    for (let i = 0; i < current.equipmentRequests.length; i++) {
      const a = current.equipmentRequests[i];
      const b = original.equipmentRequests[i];
      if (a.equipmentId !== b.equipmentId || a.quantity !== b.quantity) return true;
    }

    // Helper to safely convert to ISO string
    const toISO = (val: Date | string | null | undefined): string => {
      if (!val) return '';
      if (val instanceof Date) return val.toISOString();
      if (typeof val === 'string') {
        const d = new Date(val);
        return isNaN(d.getTime()) ? '' : d.toISOString();
      }
      return '';
    };

    // Compare dates
    if (current.dates.length !== original.dates.length) return true;
    for (let i = 0; i < current.dates.length; i++) {
      const a = current.dates[i];
      const b = original.dates[i];

      if (toISO(a.date) !== toISO(b.date)) return true;
      if (toISO(a.setupTime) !== toISO(b.setupTime)) return true;
      if (toISO(a.eventStart) !== toISO(b.eventStart)) return true;
      if (toISO(a.eventEnd) !== toISO(b.eventEnd)) return true;
      if (toISO(a.teardownTime) !== toISO(b.teardownTime)) return true;
      if ((a.placeId || '') !== (b.placeId || '')) return true;
      if ((a.placeOther || '') !== (b.placeOther || '')) return true;
    }

    return false;
  }, [form.values]);

  // --- Handlers ---
  const addDateEntry = () => {
    const minDate = getMinDate();
    form.setFieldValue('dates', [...form.values.dates, createDateEntry(minDate)]);
  };

  const removeDateEntry = (id: string) => {
    if (form.values.dates.length <= 1) return;
    form.setFieldValue(
      'dates',
      form.values.dates.filter((d) => d.id !== id)
    );
  };

  const updateDateEntry = (id: string, field: keyof DateEntry, value: Date) => {
    const updated = form.values.dates.map((entry) => {
      if (entry.id !== id) return entry;

      const setupTime = entry.setupTime || new Date();
      const eventStart = entry.eventStart || new Date();
      const eventEnd = entry.eventEnd || new Date();
      const teardownTime = entry.teardownTime || new Date();

      const setupHours = setupTime.getHours();
      const setupMinutes = setupTime.getMinutes();
      const startHours = eventStart.getHours();
      const startMinutes = eventStart.getMinutes();
      const endHours = eventEnd.getHours();
      const endMinutes = eventEnd.getMinutes();
      const teardownHours = teardownTime.getHours();
      const teardownMinutes = teardownTime.getMinutes();

      const newSetupTime = new Date(value);
      newSetupTime.setHours(setupHours, setupMinutes, 0, 0);
      const newEventStart = new Date(value);
      newEventStart.setHours(startHours, startMinutes, 0, 0);
      const newEventEnd = new Date(value);
      newEventEnd.setHours(endHours, endMinutes, 0, 0);
      const newTeardownTime = new Date(value);
      newTeardownTime.setHours(teardownHours, teardownMinutes, 0, 0);

      return {
        ...entry,
        date: value,
        dateStr: formatDateStr(value),
        setupTime: newSetupTime,
        eventStart: newEventStart,
        eventEnd: newEventEnd,
        teardownTime: newTeardownTime,
        setupTimeStr: formatTimeString(newSetupTime),
        eventStartStr: formatTimeString(newEventStart),
        eventEndStr: formatTimeString(newEventEnd),
        teardownTimeStr: formatTimeString(newTeardownTime),
      };
    });

    form.setFieldValue('dates', updated);
  };

  const updateDateEntryTime = (id: string, field: keyof DateEntry, timeStr: string) => {
    const updated = form.values.dates.map((entry) => {
      if (entry.id !== id) return entry;

      const currentDate = entry.date || new Date();
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      const day = currentDate.getDate();

      const [hours, minutes] = timeStr.split(':').map(Number);
      const newDate = new Date(year, month, day, hours || 0, minutes || 0);

      const fieldMap: Record<string, keyof DateEntry> = {
        'setupTime': 'setupTime',
        'eventStart': 'eventStart',
        'eventEnd': 'eventEnd',
        'teardownTime': 'teardownTime',
      };

      const dateField = fieldMap[field as string];
      if (!dateField) return entry;

      return {
        ...entry,
        [dateField]: newDate,
        [`${field}Str` as keyof DateEntry]: timeStr,
      };
    });

    form.setFieldValue('dates', updated);
  };

  const handleQuantityChange = (equipmentId: string, value: number | string) => {
    const numValue = typeof value === 'string' ? parseInt(value, 10) : value;
    if (isNaN(numValue) || numValue < 1) return;
    const updated = form.values.equipmentRequests.map((req) =>
      req.equipmentId === equipmentId ? { ...req, quantity: numValue } : req
    );
    form.setFieldValue('equipmentRequests', updated);
  };

  const checkSchedulingConflicts = async (dates: DateEntry[]): Promise<string | null> => {
    try {
      const res = await fetch('/api/frf/check_schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dates: dates.map(d => d.date.toISOString()),
          venueIds: dates.map(d => d.placeId).filter(Boolean),
          excludeId: editData?.id,
        }),
      });

      const result = await res.json();
      if (!result.success) {
        return result.message || 'Scheduling conflict detected.';
      }
      return null;
    } catch (err) {
      console.error('Error checking schedule:', err);
      return 'Unable to check schedule availability. Please try again.';
    }
  };

  const nextStep = async () => {
    let hasError = false;

    if (activeStep === 0) {
      const eventNameResult = form.validateField('eventName');
      if (eventNameResult.hasError) hasError = true;
      const datesResult = form.validateField('dates');
      if (datesResult.hasError) hasError = true;
      const attendeesResult = form.validateField('attendeesCount');
      if (attendeesResult.hasError) hasError = true;

      const conflictError = await checkSchedulingConflicts(form.values.dates);
      if (conflictError) {
        setSchedulingError(conflictError);
        return;
      }

      if (hasError) return;
      setActiveStep((prev) => prev + 1);

    } else if (activeStep === 1) {
      if (form.values.equipmentRequests.length === 0) {
        const confirm = window.confirm(
          'No equipment has been selected for this reservation.\n\nAre you sure you want to proceed without any equipment?'
        );
        if (!confirm) return;
      }
      setActiveStep((prev) => prev + 1);
    } else if (activeStep === 2) {
      if (!isDraftMode) {   // 🆕 drafts can proceed without notes/attachments
        const notesResult = form.validateField('requestorNotes');
        if (notesResult.hasError) hasError = true;
        const attachmentsResult = form.validateField('attachments');
        if (attachmentsResult.hasError) hasError = true;
      }

      if (hasError) return;

      if (isEditing && attachmentsToKeep.length > 0 && form.values.attachments.length === 0) {
        const confirm = window.confirm(
          'You have existing attachments and did not upload any new files.\n\nAre you sure you want to proceed without adding new documents?'
        );
        if (!confirm) return;
      }

      setActiveStep((prev) => prev + 1);
    } else {
      setActiveStep((prev) => prev + 1);
    }
  };

  const prevStep = () => setActiveStep((prev) => prev - 1);

  // ---- Attachment helpers ----
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getFileMeta = (file: File): { icon: JSX.Element; color: string } => {
    if (file.type.startsWith('image/')) return { icon: <IconPhoto size={18} />, color: 'grape' };
    if (file.type === 'application/pdf') return { icon: <IconFileTypePdf size={18} />, color: 'red' };
    return { icon: <IconFile size={18} />, color: 'gray' };
  };

  const removeAttachment = (index: number) => {
    form.setFieldValue(
      'attachments',
      form.values.attachments.filter((_, i) => i !== index)
    );
  };

  const handleSubmit = useCallback(async (values: FRFFormValues, bumpedIds?: string[]) => {

    if (requiresAssignments && assignments.length === 0) {
      alert('❌ You are ITO-MAIN head/OIC creating this reservation. Please assign at least one ITO staff member before submitting.');
      return;
    }

    // ----- RESCHEDULE MODE -----
    if (isRescheduleMode && editData && onReschedule) {
      if (!password) {
        setPasswordError('Password is required to request reschedule.');
        alert('❌ Please enter your password to confirm the reschedule.');
        return;
      }
      if (!rescheduleReason.trim()) {
        setPasswordError('Please provide a reason for reschedule.');
        alert('❌ Please provide a reason for the reschedule.');
        return;
      }
      if (!hasChanges()) {
        setPasswordError('No changes detected. Please modify at least one field before rescheduling.');
        alert('❌ No changes detected. Please modify at least one field before rescheduling.');
        return;
      }
      if (values.dates.length === 0) {
        alert('❌ At least one new date is required.');
        return;
      }

      // 🆕 Enforce minimum reschedule days — anchor on ORIGINAL event date,
      //    with `today` as a sanity floor (Option 2).
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const originalEarliest = editData.dates.reduce((earliest, d) => {
        const dt = new Date(d.date);
        dt.setHours(0, 0, 0, 0);
        return dt < earliest ? dt : earliest;
      }, new Date(8640000000000000));

      const anchored = new Date(originalEarliest);
      anchored.setDate(originalEarliest.getDate() + settings.minRescheduleDays);

      const minAllowedDate = anchored > today ? anchored : today;

      const earliestNewDate = values.dates.reduce((earliest, entry) => {
        const d = new Date(entry.date);
        d.setHours(0, 0, 0, 0);
        return d < earliest ? d : earliest;
      }, new Date(8640000000000000));

      if (earliestNewDate < minAllowedDate) {
        setPasswordError(
          `Reschedule date must be at least ${settings.minRescheduleDays} day(s) after the original event date.`
        );
        alert(
          `❌ Reschedule date must be at least ${settings.minRescheduleDays} day(s) after the original event date (earliest allowed: ${minAllowedDate.toLocaleDateString()}).`
        );
        return;
      }

      setSubmitting(true);
      try {
        await onReschedule(editData.id, {
          dates: values.dates,
          reason: rescheduleReason,
          type: values.type,
          eventName: values.eventName,
          attendeesCount: values.attendeesCount,
          equipmentRequests: values.equipmentRequests,
          withCharge: values.withCharge,
          requestorNotes: values.requestorNotes,
          hasPhysicalActivity: values.hasPhysicalActivity,
          assignments,
        }, password);
        onClose();
      } catch (err) {
        console.error('Reschedule error:', err);
        alert('❌ An error occurred while submitting the reschedule. Please try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // ----- RESUBMIT (EDIT) MODE -----
    if (isEditing && editData && onResubmit) {
      if (!password) {
        setPasswordError('Password is required to resubmit revision.');
        alert('❌ Please enter your password to confirm the resubmission.');
        return;
      }
      setSubmitting(true);
      try {
        await onResubmit(editData.id, { ...values, assignments }, password, attachmentsToKeep);
        onClose();
      } catch (err) {
        console.error('Resubmit error:', err);
        alert('❌ An error occurred while resubmitting. Please try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // ----- SUBMIT EXISTING DRAFT -----
    if (isDraftMode && editData && editData.status === 'DRAFT') {
      if (!password) {
        setPasswordError('Password is required to submit the draft.');
        return;
      }
      if (!values.requestorNotes || values.requestorNotes.trim() === '') {
        setPasswordError('Requestor Notes are required before submitting.');
        return;
      }
      if (attachmentsToKeep.length + values.attachments.length === 0) {
        setPasswordError('At least one attachment is required before submitting.');
        return;
      }
      setSubmitting(true);
      setPasswordError('');
      try {
        const formData = new FormData();
        formData.append('id', editData.id);
        formData.append('action', 'submit-draft');
        formData.append('password', password);
        formData.append('type', values.type);
        if (values.eventName) formData.append('eventName', values.eventName);
        formData.append('attendeesCount', String(values.attendeesCount));
        if (values.usageHours) formData.append('usageHours', String(values.usageHours));
        formData.append('withCharge', String(values.withCharge));
        formData.append('requestorNotes', values.requestorNotes || '');
        formData.append('isVenueOnly', String(values.isVenueOnly || false));
        formData.append('hasPhysicalActivity', String(values.hasPhysicalActivity || false));
        formData.append('dates', JSON.stringify(values.dates.map(d => ({
          date: d.date.toISOString(),
          setupTime: d.setupTime.toISOString(),
          eventStart: d.eventStart.toISOString(),
          eventEnd: d.eventEnd.toISOString(),
          teardownTime: d.teardownTime.toISOString(),
          placeId: d.placeId,
          placeOther: d.placeOther,
        }))));

        if (assignments.length > 0) {
          formData.append('assignments', JSON.stringify(
            assignments.map(a => ({
              userId: a.userId,
              dutyStart: a.dutyStart instanceof Date ? a.dutyStart.toISOString() : a.dutyStart,
              dutyEnd: a.dutyEnd instanceof Date ? a.dutyEnd.toISOString() : a.dutyEnd,
              dutyType: a.dutyType,
              notes: a.notes,
              isOvertime: a.isOvertime,
            }))
          ));
        }

        formData.append('equipmentItems', JSON.stringify(values.equipmentRequests));
        formData.append('attachmentsToKeep', JSON.stringify(attachmentsToKeep));
        for (const file of values.attachments) {
          formData.append('newAttachments', file);
        }

        const res = await fetch('/api/frf/reservation', { method: 'PATCH', body: formData });
        const result = await res.json();
        if (res.ok) {
          onSuccess();
          onClose();
        } else {
          setPasswordError(result.message || 'Failed to submit draft');
        }
      } catch (err) {
        console.error('Submit-draft error:', err);
        setPasswordError('An error occurred');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // ----- NORMAL SUBMIT (NEW RESERVATION) -----
    if (!password) {
      setPasswordError('Password is required to create a reservation.');
      return;
    }

    // 🆕 BOT preemption check
    // Skip this if `bumpedIds` is already provided — user has confirmed via the modal
    // and we don't want to re-detect conflicts after their confirmation.
    const selectedPlaces = values.dates
      .map(d => d.placeId ? places.find(p => p.id === d.placeId) : null)
      .filter(Boolean);
    const isBotBooking = selectedPlaces.some(p => p?.category === 'VIP');

    if (isBotBooking && !bumpedIds) {
      setSubmitting(true);
      try {
        const previewRes = await fetch('/api/frf/bot_preempt_preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dates: values.dates.map(d => ({
              date: d.date.toISOString(),
              eventStart: d.eventStart.toISOString(),
              eventEnd: d.eventEnd.toISOString(),
              placeId: d.placeId,
              placeOther: d.placeOther,
            })),
          }),
        });
        const previewResult = await previewRes.json();
        if (previewResult.success && previewResult.data) {
          const { autoBump, pickCandidates, picksNeeded } = previewResult.data;
          if (autoBump.length > 0 || picksNeeded > 0) {
            // Show modal
            setBotPreview({ autoBump, pickCandidates, picksNeeded });
            setSelectedPickIds([]);
            setPendingSubmitValues({ ...values, assignments });
            openBotPreview();
            setSubmitting(false);
            return;
          }
        }
      } catch (err) {
        console.error('BOT preview error:', err);
        // Continue without blocking — server will still validate
      }
    }

    setSubmitting(true);
    setPasswordError('');
    try {
      const formData = new FormData();

      const datesForSubmission = values.dates.map((entry) => ({
        date: entry.date.toISOString(),
        setupTime: entry.setupTime.toISOString(),
        eventStart: entry.eventStart.toISOString(),
        eventEnd: entry.eventEnd.toISOString(),
        teardownTime: entry.teardownTime.toISOString(),
        placeId: entry.placeId,
        placeOther: entry.placeOther,
      }));

      // Basic fields
      formData.append('type', values.type);
      formData.append('isVenueOnly', String(values.isVenueOnly || false));
      formData.append('hasPhysicalActivity', String(values.hasPhysicalActivity || false));
      if (values.eventName) formData.append('eventName', values.eventName);
      formData.append('attendeesCount', String(values.attendeesCount));
      if (values.usageHours) formData.append('usageHours', String(values.usageHours));
      formData.append('withCharge', String(values.withCharge));
      if (values.requestorNotes) formData.append('requestorNotes', values.requestorNotes);
      formData.append('password', password);

      // Equipment
      formData.append('equipmentItems', JSON.stringify(values.equipmentRequests));

      // Attachments
      for (const file of values.attachments) {
        if (file) formData.append('attachments', file);
      }

      if (values.dates.length === 0) {
        alert('At least one date is required.');
        setSubmitting(false);
        return;
      }
      formData.append('dates', JSON.stringify(datesForSubmission));

      // 🆕 Include BOT bump picks if present
      if (bumpedIds && bumpedIds.length > 0) {
        formData.append('bumpedReservationIds', JSON.stringify(bumpedIds));
      }

      const res = await fetch('/api/frf/reservation', {
        method: 'POST',
        body: formData,
      });

      const result = await res.json();
      if (res.ok) {
        alert('Reservation created successfully!');
        onSuccess();
        onClose();
      } else {
        if (result.message && result.message.toLowerCase().includes('password')) {
          setPasswordError(result.message);
        } else {
          alert(result.message || 'Failed to create reservation');
        }
      }
    } catch (err) {
      console.error(err);
      alert('An error occurred');
    } finally {
      setSubmitting(false);
    }
    }, [isRescheduleMode, isEditing, isDraftMode, editData, onReschedule, onResubmit, password, rescheduleReason, hasChanges, attachmentsToKeep, onSuccess, onClose, settings.minRescheduleDays, assignments, requiresAssignments, places]);
    
  // 🆕 Track whether the user has entered meaningful data — used to warn on close
  // Uses render-phase sync (no useEffect → no cascading-render warning).
  // Same pattern as approvalTimeline.tsx, navbar.tsx, and page.tsx.

  // Reset the flag when the modal closes (safe — setState during render is
  // fine when the condition can't loop, since next render short-circuits).
  const [prevOpened, setPrevOpened] = useState(opened);
  if (opened !== prevOpened) {
    setPrevOpened(opened);
    if (!opened && hasUserInteraction) {
      setHasUserInteraction(false);
    }
  }

  const hasMeaningfulData =
    (form.values.eventName?.trim() || '') !== '' ||
    (form.values.requestorNotes?.trim() || '') !== '' ||
    form.values.equipmentRequests.length > 0 ||
    form.values.attachments.length > 0 ||
    attachmentsToKeep.length > 0 ||
    rescheduleReason.trim() !== '' ||
    assignments.length > 0; 

  if (opened && hasMeaningfulData && !hasUserInteraction) {
    setHasUserInteraction(true);
  }

    const selectedPlaceIds = useMemo(
      () => form.values.dates.map(d => d.placeId).filter(Boolean) as string[],
      [form.values.dates]
    );

    // 🆕 Check if this booking uses any VIP venue (BOT priority)
    const isBotBooking = useMemo(
      () => selectedPlaceIds.some(id => places.find(p => p.id === id)?.category === 'VIP'),
      [selectedPlaceIds, places]
    );

    const relevantEquipment = useMemo(() => {
      if (selectedPlaceIds.length === 0) return equipment;

      const selectedBranches = [
        ...new Set(
          selectedPlaceIds
            .map(id => places.find(p => p.id === id)?.branch)
            .filter(Boolean) as string[]
        ),
      ];

      return equipment.filter(e => {
        if (!e.branch) return true;
        if (!selectedBranches.includes(e.branch)) return false;
        if (!e.places || e.places.length === 0) return true;
        return e.places.some(ep => selectedPlaceIds.includes(ep.placeId));
      });
    }, [equipment, selectedPlaceIds, places]);

    const isEquipmentBundled = useCallback((e: Equipment): boolean => {
      if (!e.places) return false;
      return e.places.some(
        ep => ep.isBundled && selectedPlaceIds.includes(ep.placeId)
      );
    }, [selectedPlaceIds]);

    // 🆕 List of bundled items currently in scope
    const bundledInScope = useMemo(
      () => relevantEquipment.filter(e => isEquipmentBundled(e)),
      [relevantEquipment, isEquipmentBundled]
    );

    // 🆕 Dynamic equipment cards — strictly limited to departments listed
    //    in Settings → Equipment-Lending Departments. If a dept isn't on
    //    that list, their equipment is hidden even if records exist in the
    //    DB — keeps the FRF form consistent with the approval flow (no
    //    orphaned equipment that can't trigger an approval step).
    const equipmentByDept = useMemo(() => {
      const grouped: Record<string, Equipment[]> = {};
      for (const eq of relevantEquipment) {
        const dept = eq.departmentCode || 'UNASSIGNED';
        if (!grouped[dept]) grouped[dept] = [];
        grouped[dept].push(eq);
      }

      const order = settings.equipmentLendingDepartments ?? [];

      // Strict filter: only show depts that are (a) in the lending list AND
      // (b) actually have equipment. Non-lending depts with stray DB rows
      // are silently dropped.
      const finalOrder = order.filter(d => grouped[d]?.length > 0);

      return finalOrder.map((deptCode, index) => ({
        deptCode,
        color: getDepartmentColor(deptCode, index),
        items: grouped[deptCode],
      }));
    }, [relevantEquipment, settings.equipmentLendingDepartments]);

    if (settings.enableVipMode === false && minDatePreset === 'tomorrow') {
      setMinDatePreset('sevenDays');
    }

    // 🆕 Clear VIP placeIds kapag nag-leave ng VIP mode
    useEffect(() => {
      if (minDatePreset === 'tomorrow') return; // still VIP mode
      if (places.length === 0) return;

      const hasVipSelected = form.values.dates.some((d) =>
        places.some((p) => p.id === d.placeId && p.category === 'VIP')
      );

      if (hasVipSelected) {
        form.setFieldValue(
          'dates',
          form.values.dates.map((d) => {
            const isVip = places.some((p) => p.id === d.placeId && p.category === 'VIP');
            return isVip ? { ...d, placeId: undefined } : d;
          })
        );
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [minDatePreset, places]);

    useEffect(() => {
      if (!opened) return;
      if (selectedPlaceIds.length === 0) return;
      if (equipment.length === 0) return;

      const idsToAdd: string[] = [];

      selectedPlaceIds.forEach(placeId => {
        // Skip if we already auto-checked for this venue in this session
        if (autoCheckedPlacesRef.current.has(placeId)) return;

        // Find bundled equipment for this venue
        const bundled = equipment.filter(e =>
          e.places?.some(ep => ep.placeId === placeId && ep.isBundled)
        );

        bundled.forEach(e => {
          const alreadySelected = form.values.equipmentRequests.some(
            r => r.equipmentId === e.id
          );
          if (!alreadySelected) {
            idsToAdd.push(e.id);
          }
        });

        autoCheckedPlacesRef.current.add(placeId);
      });

      if (idsToAdd.length > 0) {
        form.setFieldValue('equipmentRequests', [
          ...form.values.equipmentRequests,
          ...idsToAdd.map(id => ({ equipmentId: id, quantity: 1 })),
        ]);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [opened, selectedPlaceIds, equipment]);

  // Determine modal title
  const modalTitle = isRescheduleMode
    ? (editData?.status === 'BOT_PREEMPTED' ? 'Request Reschedule (BOT Preempted)' : 'Request Reschedule')
    : isEditing
    ? 'Edit Reservation'
    : 'New Facility Reservation';

  // --- Local close handler with unsaved-data confirmation ---
  const handleLocalClose = () => {
    if (submitting) return;
    if (hasUserInteraction) {
      const confirmed = window.confirm(
        'You have unsaved changes. Are you sure you want to close this form?'
      );
      if (!confirmed) return;
    }

    setPassword('');
    setPasswordError('');
    setRescheduleReason('');
    setSchedulingError(null);
    setActiveStep(0);
    originalValuesRef.current = null;
    setHasUserInteraction(false);
    onClose();
  };

  // Store original values for reschedule change detection (no state setters)
  useEffect(() => {
    if (opened && isRescheduleMode && editData) {
      const initial = getInitialFormValues;
      originalValuesRef.current = JSON.parse(JSON.stringify(initial));
    }
  }, [opened, isRescheduleMode, editData, getInitialFormValues]);

  const handleSaveDraftClick = async () => {
    const datesResult = form.validateField('dates');
    if (datesResult.hasError) {
      alert('Please complete the date and time fields before saving as draft.');
      return;
    }
    const nameResult = form.validateField('eventName');
    if (nameResult.hasError) {
      alert('Please provide an event/activity name before saving as draft.');
      return;
    }
    const attendeesResult = form.validateField('attendeesCount');
    if (attendeesResult.hasError) {
      alert('Please fix the attendees count before saving as draft.');
      return;
    }
    if (!onSaveDraft) return;

    const draftId = editData?.status === 'DRAFT' ? editData.id : null;
    try {
      await onSaveDraft(draftId, { ...form.values, assignments }, attachmentsToKeep);
    } catch (err) {
      console.error('Save-draft error:', err);
      alert('Failed to save draft');
    }
  };

  const pseudoRequestForAssignment: FacilityReservation = {
    id: 'DRAFT',
    referenceId: 'DRAFT',
    requestorId: currentUser?.id || '',
    requestor: {
      id: currentUser?.id || '',
      fname: currentUser?.fname || '',
      lname: currentUser?.lname || '',
      email: currentUser?.email || '',
      departmentCode: currentUser?.departmentCode || '',
    },
    requestorDept: currentUser?.departmentCode || '',
    type: form.values.type,
    eventName: form.values.eventName,
    attendeesCount: form.values.attendeesCount,
    usageHours: form.values.usageHours,
    withCharge: form.values.withCharge,
    equipmentRequests: [],
    attachments: [],
    requestorNotes: form.values.requestorNotes,
    status: 'DRAFT',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    approvals: [],
    assignments: [],
    dates: form.values.dates,
    isVenueOnly: form.values.isVenueOnly,
  };

  return (
    <>
    <Modal
      opened={opened}
      onClose={handleLocalClose}
      size="90%"
      fullScreen={isMobile}
      title={
        <Group gap="xs">
          <IconCalendarEvent size={20} />
          <Text fw={700} size="xl">
            {modalTitle}
          </Text>
        </Group>
      }
      zIndex={200}
      padding="lg"
      radius="md"
      centered
      closeOnClickOutside={false}
      closeOnEscape={!submitting}
      withCloseButton={!submitting}
      styles={{
        inner: {
          paddingLeft: 'var(--sidebar-offset, 0)',
          transition: 'padding-left 0.25s ease',
        },
      }}
    >
        <form
          style={{ position: 'relative' }}
        onSubmit={(e) => {
          e.preventDefault();

        const validationResult = form.validate();
        //console.log('Validation result:', validationResult);

        if (validationResult.hasErrors) {
          const firstErrorKey = Object.keys(validationResult.errors)[0];
          const firstError = validationResult.errors[firstErrorKey];
          alert(`❌ ${firstError}`);
          return;
        }

        handleSubmit({ ...form.values, assignments });
      }}>
        <LoadingOverlay
          visible={submitting}
          zIndex={1000}
          overlayProps={{ radius: 'md', blur: 2 }}
        />
        {/* 🆕 BOT Preemption banner — shows during reschedule mode only */}
        {isRescheduleMode && editData?.status === 'BOT_PREEMPTED' && (
          <Alert
            icon={<IconAlertTriangle size={isMobile ? 16 : 20} />}
            color="red"
            radius="md"
            mb="md"
            title="⚠️ Preempted by BOT Priority Booking"
          >
            <Text size="sm" fw={500} style={{ whiteSpace: 'pre-wrap' }}>
              Your reservation <b>{editData.referenceId}</b> was preempted by a{' '}
              <b>Board of Trustees Event</b>
              {preemptedByRefId ? <> (<b>{preemptedByRefId}</b>)</> : null}
              {editData.botPreemptedAt ? (
                <> on <b>{new Date(editData.botPreemptedAt).toLocaleDateString('en-US', {
                  month: 'long', day: 'numeric', year: 'numeric',
                })}</b></>
              ) : null}.
            </Text>
            <Text size="xs" c="dimmed" mt={6}>
              This reschedule is required to resolve the venue + staffing conflict. Please select a new date below.
            </Text>
          </Alert>
        )}

        {/* 🆕 Persistent revision reason banner — visible on every step */}
        {revisionInfo && (
          <Alert
            icon={<IconRefresh size={isMobile ? 16 : 18} />}
            color="orange"
            radius="md"
            mb="md"
            title={`Revision Requested by ${revisionInfo.dept}`}
          >
            <Text size="sm" fw={500} style={{ whiteSpace: 'pre-wrap' }}>
              {revisionInfo.reason}
            </Text>
            {(revisionInfo.performedBy || revisionInfo.performedAt) && (
              <Text size="xs" c="dimmed" mt={4}>
                {revisionInfo.performedAt && (
                  <>Requested on {new Date(revisionInfo.performedAt).toLocaleString()}</>
                )}
                {revisionInfo.performedBy && (
                  <> by <b>{revisionInfo.performedBy}</b></>
                )}
              </Text>
            )}
            <Text size="xs" c="dimmed" mt={6} fs="italic">
              Please address the above before resubmitting. Earlier approvals will be preserved —
              the flow will resume from <b>{revisionInfo.dept}</b>.
            </Text>
          </Alert>
        )}

        <Stepper
          active={activeStep}
          onStepClick={setActiveStep}
          allowNextStepsSelect={false}
          color="blue"
          size={isMobile ? 'xs' : 'md'}
          mb={isMobile ? 'md' : 'xl'}
          iconSize={isMobile ? 26 : 42}
          styles={{
            stepLabel: { fontSize: isMobile ? 10 : undefined },
            stepDescription: {
              display: isMobile ? 'none' : undefined,
              fontSize: 11,
            },
            separator: { marginLeft: isMobile ? 4 : 8, marginRight: isMobile ? 4 : 8 },
          }}
        >
          <Stepper.Step
            label="Basic Info"
            description="Type, dates, place"
            icon={<IconInfoCircle size={isMobile ? 12 : 18} />}
          />
          <Stepper.Step
            label="Equipment"
            description="Select needed equipment"
            icon={<IconDeviceFloppy size={isMobile ? 12 : 18} />}
          />
          <Stepper.Step
            label="Files & Notes"
            description="Upload documents"
            icon={<IconClock size={isMobile ? 12 : 18} />}
          />
          <Stepper.Step
            label="Review"
            description="Confirm details"
            icon={<IconCheck size={isMobile ? 12 : 18} />}
          />
        </Stepper>

        {/* Step 1: Basic Info */}
        {activeStep === 0 && (
          <Box p="md">
            <Alert icon={<IconInfoCircle size={16} />} color="blue" radius="md" mb="lg">
              Fill up the event type, dates, place, and other basic information. Ensure that the starting time is at least one (1) hour before the actual event start time.
              <br></br><br></br>
              <i>Sagutan kung anong uri ng reservation ang magaganap. Isama ang mga detalye ng petsa, lugar, at iba pang impormasyon. Siguraduhing ang starting time ay hindi bababa sa isang (1) oras bago ang actual event start.</i>
            </Alert>
            <Grid gap="md">
              <Grid.Col span={12}>
                <Checkbox
                  label="Venue Only (No ITO Staff Needed)"
                  description="Check this if the event only requires the venue and no ITO technical support."
                  {...form.getInputProps('isVenueOnly')}
                  size="sm"
                />
              </Grid.Col>
              <Grid.Col span={12}>
                <Checkbox
                  label="Includes Physical Activity"
                  description="Check if this event involves physical activities (sports, PE classes, etc.). This adds the Health Services Office as an informational recipient."
                  {...form.getInputProps('hasPhysicalActivity', { type: 'checkbox' })}
                  size="sm"
                />
              </Grid.Col>
              <Grid.Col span={12}>
                <Radio.Group
                  label="Reservation Type"
                  value={form.values.type}
                  onChange={(val) => {
                    form.setFieldValue('type', val as ReservationType);
                  }}
                  required
                  size="sm"
                >
                  <Group mt="xs">
                    <Radio value="EMPLOYEE_ONLY" label="Employee Only" />
                    <Radio value="WITH_STUDENTS" label="With Students" />
                  </Group>
                </Radio.Group>
              </Grid.Col>
              <Grid.Col span={12}>
                <TextInput
                  label="Event / Activity Name"
                  placeholder="e.g., Christmas Party, Seminar, etc."
                  {...form.getInputProps('eventName')}
                  required
                  size="sm"
                />
              </Grid.Col>
              {/* 🆕 VIP visibility: SuperUser always sees; others via settings.vipVisibleDepartments */}
              {(() => {
                const canSeeVip =
                  currentUser?.role === 'SuperUser' ||
                  (isHeadOrOIC &&
                    settings.vipVisibleDepartments?.includes(currentUser?.departmentCode ?? ''));
                const showVipPanel = canSeeVip && settings.enableVipMode !== false;
                if (!showVipPanel) return null;
                return (
                  <Grid.Col span={12}>
                    <Radio.Group
                      label="Event Priority Level"
                      value={minDatePreset}
                      onChange={(val) => setMinDatePreset(val as typeof minDatePreset)}
                      size="sm"
                    >
                      <Group mt="xs" gap="sm">
                        <Radio
                          value="tomorrow"
                          label={`(VIP/BOT) Tomorrow (${settings.minAdvanceDaysVIP} day${settings.minAdvanceDaysVIP === 1 ? '' : 's'})`}
                        />
                        <Radio value="sevenDays" label="REGULAR" />
                      </Group>
                    </Radio.Group>
                    {minDatePreset === 'tomorrow' && (
                      <Alert icon={<IconInfoCircle size={14} />} color="violet" mt="xs" p="xs">
                        <Text size="xs">
                          <b>VIP/BOT Mode active.</b> VIP/BOT venues (⭐) are now selectable. VIP/BOT events bypass specific restrictions.
                        </Text>
                      </Alert>
                    )}
                  </Grid.Col>
                );
              })()}
              <Grid.Col span={12}>
                <Text fw={600} size="sm" mb="xs">
                  Event Dates & Times
                </Text>
                {isRescheduleMode && (
                  <>
                    <Divider label="Original Dates" labelPosition="center" />
                    <Stack gap="xs" mb="md">
                      {editData?.dates?.map((d, i) => (
                        <Paper key={i} withBorder p="xs" radius="sm" bg="var(--mantine-color-gray-0)">
                          <Text size="sm">
                            {new Date(d.eventStart).toLocaleString()} – {new Date(d.eventEnd).toLocaleString()}
                          </Text>
                          <Text size="xs" c="dimmed">Place: {d.place?.name || d.placeOther || 'TBA'}</Text>
                        </Paper>
                      ))}
                    </Stack>
                    <Divider label="New Dates" labelPosition="center" />
                    {isRescheduleMode && (
                      <Alert icon={<IconInfoCircle size={16} />} color="yellow" mb="md">
                        New dates must be at least <b>{settings.minRescheduleDays} day(s)</b> after the
                        original event date. The earliest date you can pick is{' '}
                        <b>{getMinDate().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</b>.
                      </Alert>
                    )}
                  </>
                )}
                <ScrollArea h={400} type="auto" offsetScrollbars>
                  <Stack gap="sm">
                    {form.values.dates.map((entry, index) => (
                      <Paper
                        key={entry.id}
                        withBorder
                        p={isMobile ? 'sm' : 'xl'}
                        radius="md"
                        bg="light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-7))"
                        style={{ position: 'relative', overflow: 'hidden' }}
                      >
                        {/* Header */}
                        <Group justify="space-between" mb="xs">
                          <Group gap="xs">
                            <Badge color="blue" variant="filled" size="sm">
                              Date #{index + 1}
                            </Badge>
                            {entry.date && (
                              <Text size="11px" c="dimmed" fw={700}>
                                {entry.date.toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })}
                              </Text>
                            )}
                          </Group>
                          {form.values.dates.length > 1 && (
                            <ActionIcon color="red" size="sm" onClick={() => removeDateEntry(entry.id)}>
                              <IconTrash size={14} />
                            </ActionIcon>
                          )}
                          {schedulingError && (
                            <Alert color="red" icon={<IconAlertCircle size={16} />} mt="xs">
                              {schedulingError}
                            </Alert>
                          )}
                        </Group>
                        <Box
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: isMobile ? 8 : 16,
                            alignItems: 'flex-start',
                          }}
                        >
                          {/* === Date Picker === */}
                          <Box
                            style={{
                              flex: isMobile ? '1 1 100%' : '0 0 220px',
                              minWidth: 0,
                            }}
                          >
                            <DatePicker
                              value={entry.dateStr}
                              onChange={(val: string | null) => {
                                if (val) {
                                  const date = new Date(val);
                                  if (!isNaN(date.getTime())) {
                                    updateDateEntry(entry.id, 'date', date);
                                  }
                                }
                              }}
                              minDate={getMinDate()}
                              size="xs"
                              style={{ width: '100%' }}
                            />
                          </Box>

                          <Box
                            style={{
                              flex: '1 1 260px',
                              minWidth: 0,
                            }}
                          >
                            <Stack gap="xs">
                              {/* Row 1: Setup + Event Start */}
                              <SimpleGrid cols={{ base: 2, sm: 2 }} spacing="sm">
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    Setup
                                  </Text>
                                  <TimeInput
                                    value={entry.setupTimeStr}
                                    onChange={(e) => {
                                      const time = e.currentTarget.value;
                                      updateDateEntryTime(entry.id, 'setupTime', time);
                                    }}
                                    size="sm"
                                    required
                                    styles={(theme) => ({
                                      input: {
                                        fontSize: '14px',
                                        padding: '4px 8px',
                                        height: '32px',
                                      },
                                    })}
                                  />
                                </div>
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    Start
                                  </Text>
                                  <TimeInput
                                    value={entry.eventStartStr}
                                    onChange={(e) => {
                                      const time = e.currentTarget.value;
                                      updateDateEntryTime(entry.id, 'eventStart', time);
                                    }}
                                    size="sm"
                                    required
                                    styles={(theme) => ({
                                      input: {
                                        fontSize: '14px',
                                        padding: '4px 8px',
                                        height: '32px',
                                      },
                                    })}
                                  />
                                </div>
                              </SimpleGrid>

                              {/* Row 2: Event End + Teardown */}
                              <SimpleGrid cols={{ base: 2, sm: 2 }} spacing="sm">
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    End
                                  </Text>
                                  <TimeInput
                                    value={entry.eventEndStr}
                                    onChange={(e) => {
                                      const time = e.currentTarget.value;
                                      updateDateEntryTime(entry.id, 'eventEnd', time);
                                    }}
                                    size="sm"
                                    required
                                    styles={(theme) => ({
                                      input: {
                                        fontSize: '14px',
                                        padding: '4px 8px',
                                        height: '32px',
                                      },
                                    })}
                                  />
                                </div>
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    Teardown
                                  </Text>
                                  <TimeInput
                                    value={entry.teardownTimeStr}
                                    onChange={(e) => {
                                      const time = e.currentTarget.value;
                                      updateDateEntryTime(entry.id, 'teardownTime', time);
                                    }}
                                    size="sm"
                                    required
                                    styles={(theme) => ({
                                      input: {
                                        fontSize: '14px',
                                        padding: '4px 8px',
                                        height: '32px',
                                      },
                                    })}
                                  />
                                </div>
                              </SimpleGrid>

                              {/* Row 3: Venue + Other Venue */}
                              <SimpleGrid cols={{ base: 2, sm: 2 }} spacing="sm">
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    Venue
                                  </Text>
                                  <Select
                                    placeholder="Select venue"
                                    data={availablePlaces.map((p) => ({
                                      value: p.id,
                                      label: p.category === 'VIP' ? `⭐ ${p.name}` : p.name,
                                    }))}
                                    value={entry.placeId}
                                    onChange={(val) => {
                                      const updated = form.values.dates.map((e) =>
                                        e.id === entry.id ? { ...e, placeId: val ?? undefined, placeOther: '' } : e
                                      );
                                      form.setFieldValue('dates', updated);
                                    }}
                                    clearable
                                    size="sm"
                                    searchable
                                    nothingFoundMessage="No venue found"
                                    styles={(theme) => ({
                                      input: { fontSize: '14px', padding: '4px 8px', height: '32px' },
                                    })}
                                  />
                                </div>
                                <div>
                                  <Text size="sm" fw={600} c="dimmed" mb={2}>
                                    Other Venue
                                  </Text>
                                  <TextInput
                                    placeholder="Custom venue"
                                    value={entry.placeOther}
                                    onChange={(e) => {
                                      const updated = form.values.dates.map((dateEntry) =>
                                        dateEntry.id === entry.id
                                          ? { ...dateEntry, placeOther: e.currentTarget.value, placeId: undefined }
                                          : dateEntry
                                      );
                                      form.setFieldValue('dates', updated);
                                    }}
                                    size="sm"
                                    styles={(theme) => ({
                                      input: { fontSize: '14px', padding: '4px 8px', height: '32px' },
                                    })}
                                  />
                                </div>
                              </SimpleGrid>
                            </Stack>
                          </Box>
                        </Box>
                      </Paper>
                    ))}
                  </Stack>
                </ScrollArea>

                <Button
                  variant="dashed"
                  color="blue"
                  fullWidth
                  mt="sm"
                  onClick={addDateEntry}
                  leftSection={<IconPlus size={14} />}
                  size="xs"
                  style={{ borderStyle: 'dashed', borderWidth: '2px' }}
                >
                  Add Another Date
                </Button>

                {form.errors.dates && (
                  <Text c="red" size="xs" mt="xs">
                    {form.errors.dates}
                  </Text>
                )}
              </Grid.Col>

              <Grid.Col span={6}>
                <NumberInput
                  label="Attendees Count"
                  min={1}
                  {...form.getInputProps('attendeesCount')}
                  required
                  size="sm"
                />
              </Grid.Col>
              <Grid.Col span={6}>
                <NumberInput
                  label="Usage Hours (electricity/lighting)"
                  min={0}
                  step={0.5}
                  {...form.getInputProps('usageHours')}
                  size="sm"
                />
              </Grid.Col>
              <Grid.Col span={12}>
                <Checkbox
                  label="With Charge (Lighting & Electricity)"
                  {...form.getInputProps('withCharge')}
                  size="sm"
                />
              </Grid.Col>
            </Grid>
          </Box>
        )}

        {/* Step 2: Equipment */}
        {activeStep === 1 && (
          <Box p="md">
            <Alert icon={<IconInfoCircle size={16} />} color="blue" radius="md" mb="lg">
              Choose equipment from ITO, PSMO/FMO, and OP departments. Indicate quantity for each item (if applicable).
              <br></br><br></br>
              <i>Pumili ng kagamitan mula sa ITO, PSMO/FMO, at OP departments. Tukuyin ang dami para sa bawat item (kung naaangkop).</i>
            </Alert>

            {selectedPlaceIds.length > 0 && (
              <Alert icon={<IconInfoCircle size={16} />} color="grape" radius="md" mb="lg">
                Showing usable equipment for: <b>
                  {selectedPlaceIds
                    .map(id => {
                      const p = places.find(pp => pp.id === id);
                      return p ? `${p.name} (${p.branch})` : id;
                    })
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .join(', ')}
                </b>
                {' '}+ global equipment.
              </Alert>
            )}

            {bundledInScope.length > 0 && (
              <Alert
                icon={<span style={{ fontSize: 16 }}>⭐</span>}
                color="orange"
                radius="md"
                mb="lg"
                title="This venue has its own set of Equipment"
              >
                The following items are <b>automatically included</b> (you can uncheck them if
                not needed):
                <ul style={{ marginTop: 4, marginBottom: 0, paddingLeft: 20, fontSize: 13 }}>
                  {bundledInScope.map(e => (
                    <li key={e.id}>
                      <b>{e.name}</b> ({e.departmentCode})
                    </li>
                  ))}
                </ul>
                <Text size="xs" c="dimmed" mt={4}>
                  Anything else you add below is considered an <b>add-on</b>.
                </Text>
              </Alert>
            )}

            {equipmentByDept.length === 0 ? (
              <Alert icon={<IconInfoCircle size={16} />} color="gray" radius="md">
                No equipment available for the selected venue/branch combination.
              </Alert>
            ) : (
              <SimpleGrid
                cols={{
                  base: 1,
                  sm: Math.min(2, equipmentByDept.length),
                  lg: Math.min(4, equipmentByDept.length),
                }}
                spacing={isMobile ? 'sm' : 'lg'}
              >
                {equipmentByDept.map(({ deptCode, color, items }) => (
                  <Card key={deptCode} withBorder p={isMobile ? 'sm' : 'md'} radius="md">
                    <Text fw={700} size="sm" mb="md" color={color}>
                      {deptCode === 'ITO-MAIN' ? 'ITO' : deptCode} Equipment
                    </Text>
                    <Stack gap="sm">
                      {items.map((e) => (
                        <Paper key={e.id} withBorder p="xs" radius="sm">
                          <Group grow align="center">
                            <Checkbox
                              label={
                                <Text size={isMobile ? 'xs' : 'sm'}>
                                  {isEquipmentBundled(e) && (
                                    <Badge
                                      component="span"
                                      size="xs"
                                      color="orange"
                                      variant="filled"
                                      mr={4}
                                      style={{ verticalAlign: 'middle' }}
                                    >
                                      ⭐SET
                                    </Badge>
                                  )}
                                  {e.name}{' '}
                                  {e.isSingleItem ? (
                                    <Text component="span" size="xs" c="dimmed">
                                      (Single Item)
                                    </Text>
                                  ) : (
                                    <Text component="span" size="xs" c="dimmed">
                                      (Available: {e.quantityAvailable - (e.quantityReserved || 0)})
                                      {e.quantityReserved ? ` · ${e.quantityReserved} reserved` : ''})
                                    </Text>
                                  )}
                                </Text>
                              }
                              checked={form.values.equipmentRequests.some(
                                (req) => req.equipmentId === e.id
                              )}
                              onChange={(ev) => {
                                if (ev.currentTarget.checked) {
                                  form.setFieldValue('equipmentRequests', [
                                    ...form.values.equipmentRequests,
                                    { equipmentId: e.id, quantity: 1 },
                                  ]);
                                } else {
                                  form.setFieldValue(
                                    'equipmentRequests',
                                    form.values.equipmentRequests.filter(
                                      (req) => req.equipmentId !== e.id
                                    )
                                  );
                                }
                              }}
                            />
                            {!e.isSingleItem &&
                              form.values.equipmentRequests.some(
                                (req) => req.equipmentId === e.id
                              ) && (
                                <NumberInput
                                  size="xs"
                                  min={1}
                                  max={e.quantityAvailable - (e.quantityReserved || 0)}
                                  value={
                                    form.values.equipmentRequests.find(
                                      (req) => req.equipmentId === e.id
                                    )?.quantity || 1
                                  }
                                  onChange={(val) => handleQuantityChange(e.id, val)}
                                  style={{ width: 80 }}
                                />
                              )}
                          </Group>
                        </Paper>
                      ))}
                    </Stack>
                  </Card>
                ))}
              </SimpleGrid>
            )}
          </Box>
        )}

        {/* Step 3: Attachments & Notes */}
        {activeStep === 2 && (
          <Box p="md">
            <Alert icon={<IconInfoCircle size={16} />} color="grape" radius="md" mb="lg">
              <Text fw={600} mb={4}>Required Attachments</Text>
              <Text size="sm">
                Upload the following documents:
                <br />
                • <b>For Student Activities:</b> Permit to Conduct Student Activities (PCSA)
                <br />
                • <b>For ALL events:</b> <strong>Proof</strong> (screenshot or email receipt) that the
                <strong> Audio/Video materials, editable backdrops, and event program</strong> were sent to{' '}
                <b>event.master@ncst.edu.ph</b>.
                <br />
                &nbsp;&nbsp;&nbsp;<i>These materials are large and should be sent directly via email —
                huwag i-upload dito. Upload the proof of sending instead.</i>
                <br />
                • Any other supporting documents. Make sure to name your file/s properly for easier reviewing of your request.
              </Text>
              <br />
              <i>Mag-upload ng mga sumusunod na dokumento: Permit to Conduct Student Activities (para sa student activities);
              proof (screenshot o email receipt) na naipadala na ang audio/video materials, editable backdrops, at event program sa{' '}
              <b>event.master@ncst.edu.ph</b> — malalaki ang mga materyales na ito kaya sa email dapat ipadala, hindi dito i-upload;
              o kahit anong dokumentong sumusuporta sa request ng paggamit ng facilities. Siguraduhing maayos ang pagpapangalan ng mga na-upload na dokumento para sa mas pulidong pagsusuri ng iyong request.</i>
            </Alert>

            {isRescheduleMode && (
              <Textarea
                label="Reason for Reschedule"
                placeholder="Please explain why you need to reschedule this event (e.g., weather, emergency, etc.)"
                minRows={3}
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.currentTarget.value)}
                required
                description="Provide a clear reason for the reschedule request."
              />
            )}

            {/* === EXISTING ATTACHMENTS (to keep) === */}
            {attachmentsToKeep.length > 0 && (
              <Box>
                <Text size="xs" fw={600} c="dimmed" mb={4}>Currently attached files:</Text>
                <Stack gap="xs">
                  {attachmentsToKeep.map((path, idx) => {
                    const fileName = path.split('/').pop() || `file-${idx}`;
                    return (
                      <Paper key={idx} withBorder p="xs" radius="sm" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <IconFile size={14} />
                        <Text size="sm">{fileName}</Text>
                        <ActionIcon color="red" size="sm" onClick={() => {
                            setAttachmentsToKeep(prev => prev.filter(p => p !== path));
                          }}>
                          <IconTrash size={14} />
                        </ActionIcon>
                      </Paper>
                    );
                  })}
                </Stack>
              </Box>
            )}

            <Stack gap="md" mt="md">
              {/* === NEW FILE UPLOAD AREA === */}
              <div>
                <Text fw={600} size="sm" mb={4}>
                  Upload New Attachments {!isRescheduleMode && <Text span c="red">*</Text>}
                </Text>
                <Text size="xs" c="dimmed" mb="xs">
                  Upload PDF or image files. You can add multiple files.
                </Text>

                <FileInput
                  placeholder="Click to upload files or drag and drop"
                  multiple
                  accept="application/pdf,image/*"
                  size="sm"
                  value={form.values.attachments}
                  onChange={(files) => {
                    form.setFieldValue('attachments', files || []);
                  }}
                  styles={(theme) => ({
                    input: {
                      borderStyle: 'dashed',
                      borderWidth: '2px'
                    },
                  })}
                />

                {/* Error text only */}
                {form.errors.attachments && (
                  <Text c="red" size="xs" mt="xs">
                    {form.errors.attachments}
                  </Text>
                )}

                {form.values.attachments.length > 0 && (
                  <Box mt="sm">
                    <Text size="xs" fw={600} c="dimmed" mb={4}>
                      Uploaded Files ({form.values.attachments.length})
                    </Text>
                    <Stack gap="xs">
                      {form.values.attachments.map((file, index) => {
                        const { icon, color } = getFileMeta(file);

                        return (
                          <Paper
                            key={`${file.name}-${index}`}
                            withBorder
                            p="xs"
                            radius="sm"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 12
                            }}
                          >
                            <Group gap="sm" style={{ flex: 1, minWidth: 0 }}>
                              <ThemeIcon color={color} variant="light" size="md">
                                {icon}
                              </ThemeIcon>
                              <div style={{ minWidth: 0 }}>
                                <Text size="sm" fw={500} lineClamp={1}>
                                  {file.name}
                                </Text>
                                <Text size="xs" c="dimmed">
                                  {formatFileSize(file.size)}
                                </Text>
                              </div>
                            </Group>

                            {/* Delete button — inline on the right, large icon */}
                            <ActionIcon
                              color="red"
                              variant="filled"
                              size={38}
                              radius="md"
                              onClick={() => removeAttachment(index)}
                              aria-label={`Remove ${file.name}`}
                              onMouseEnter={() => setHoveredAttachment(index)}
                              onMouseLeave={() => setHoveredAttachment(null)}
                              style={{
                                opacity: hoveredAttachment === index ? 1 : 0.85,
                                transition: 'opacity 150ms ease',
                              }}
                            >
                              <IconTrash size={18} />
                            </ActionIcon>
                          </Paper>
                        );
                      })}
                    </Stack>
                  </Box>
                )}
              </div>

              {/* Requestor Notes */}
              <Textarea
                label="Requestor Notes"
                placeholder="Add any additional information... (Event Title, Purpose, etc.)"
                minRows={4}
                {...form.getInputProps('requestorNotes')}
                size="sm"
                required
                resize="vertical"
                description="Provide context about the event, special requests, or any other relevant details."
              />
            </Stack>
          </Box>
        )}

        {/* Step 4: Review */}
        {activeStep === 3 && (
          <Box p="md">
            {/* 🆕 BOT/VIP Priority Booking Banner */}
            {isBotBooking && (
              <Alert
                color="violet"
                icon={<IconAlertTriangle size={18} />}
                mb="lg"
                title="BOT / VIP Priority Booking"
                radius="md"
              >
                <Text size="sm" fw={500}>
                  This reservation uses one or more <b>VIP venues</b>. On submission:
                </Text>
                <ul style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.7 }}>
                  <li>Daily limits (<b>max events per day</b>) will be bypassed</li>
                  <li>Overlapping regular events on the same day may be flagged for <b>preemption</b></li>
                  <li>You will be prompted to confirm before submission if any conflicts exist</li>
                </ul>
              </Alert>
            )}

            <Alert color="blue" mb="lg" icon={<IconInfoCircle size={16} />}>
              Review your reservation details before submitting.
              <br />
              <i>Suriin ang mga detalye bago isumite.</i>
            </Alert>

            <Paper withBorder p="md" radius="md">
              <Stack gap="md">
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                  {/* 🆕 Event Priority — VIP/BOT vs Regular */}
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Event Priority</Text>
                    <Text
                      color={isBotBooking ? 'violet' : 'gray'}
                      variant={isBotBooking ? 'filled' : 'light'}
                      size="sm"
                      mt={2}
                      fw={600}
                    >
                      {isBotBooking ? '🎯 VIP / BOT Priority' : 'Regular'}
                    </Text>
                  </div>
                  {/* 🆕 Reschedule context — only if rescheduling a BOT_PREEMPTED event */}
                  {isRescheduleMode && editData?.status === 'BOT_PREEMPTED' && (
                    <div>
                      <Text size="xs" c="dimmed" fw={600}>Reason</Text>
                      <Text color="red" size="sm" mt={2} fw={600}>
                        BOT Preemption
                        {preemptedByRefId ? ` (${preemptedByRefId})` : ''}
                      </Text>
                    </div>
                  )}
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Type</Text>
                    <Text size="sm" fw={500}>{form.values.type.replace('_', ' ')}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Event / Activity</Text>
                    <Text size="sm" fw={500}>{form.values.eventName || '—'}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Venue Only?</Text>
                    <Text size="sm" fw={500}>{form.values.isVenueOnly ? 'Yes' : 'No'}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Attendees</Text>
                    <Text size="sm" fw={500}>{form.values.attendeesCount}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>Usage Hours</Text>
                    <Text size="sm" fw={500}>{form.values.usageHours || 0}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>With Charge?</Text>
                    <Text size="sm" fw={500}>{form.values.withCharge ? 'Yes' : 'No'}</Text>
                  </div>
                  <div>
                    <Text size="xs" c="dimmed" fw={600}>With Physical Activity?</Text>
                    <Text size="sm" fw={500}>{form.values.hasPhysicalActivity ? 'Yes' : 'No'}</Text>
                  </div>
                </SimpleGrid>

                <Divider />

                {/* Dates & Venues */}
                <div>
                  <Text size="xs" c="dimmed" fw={600} mb="xs">Dates & Venue/s</Text>
                  <Stack gap="xs">
                    {form.values.dates.map((d, i) => {
                      const placeName = d.placeId
                        ? places.find(p => p.id === d.placeId)?.name || d.placeId
                        : d.placeOther || 'Not specified';
                      return (
                        <Paper key={d.id} withBorder p="xs" radius="sm" bg="light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-7))">
                          <Group justify="space-between" wrap="nowrap">
                            <Badge color="blue" size="xs" variant="light">Date {i + 1}</Badge>
                            <Text size="xs" fw={500}>{formatDateOnly(d.date)}</Text>
                          </Group>
                          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" mt={4}>
                            <Text size="xs"><b>Starting Time:</b> {d.setupTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</Text>
                            <Text size="xs"><b>Event:</b> {d.eventStart.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})} – {d.eventEnd.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</Text>
                            <Text size="xs"><b>Actual Time End:</b> {d.teardownTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</Text>
                            <Text size="xs"><b>Venue:</b> {placeName}</Text>
                          </SimpleGrid>
                        </Paper>
                      );
                    })}
                  </Stack>
                </div>

                <Divider />

                {/* Equipment */}
                <div>
                  <Text size="xs" c="dimmed" fw={600} mb="xs">Equipment Requested</Text>
                  {form.values.equipmentRequests.length === 0 ? (
                    <Text size="sm" c="dimmed" fs="italic">No equipment selected</Text>
                  ) : (
                    <Group gap="xs">
                      {form.values.equipmentRequests.map((req, idx) => {
                        const eq = equipment.find(e => e.id === req.equipmentId);
                        return (
                          <Badge key={idx} color={getDepartmentColor(eq?.departmentCode || '')} variant="light" size="md">
                            {eq?.name || req.equipmentId} x {req.quantity} ({eq?.departmentCode})
                          </Badge>
                        );
                      })}
                    </Group>
                  )}
                </div>

                {form.values.requestorNotes && (
                  <>
                    <Divider />
                    <div>
                      <Text size="xs" c="dimmed" fw={600} mb="xs">Requestor Notes</Text>
                      <Text size="sm">{form.values.requestorNotes}</Text>
                    </div>
                  </>
                )}

                {form.values.attachments.length > 0 && (
                  <>
                    <Divider />
                    <div>
                      <Text size="xs" c="dimmed" fw={600} mb="xs">Attachments</Text>
                      <Stack gap="xs">
                        {form.values.attachments.map((file, idx) => {
                          const { icon, color } = getFileMeta(file);
                          return (
                            <Group key={idx} gap="sm">
                              <ThemeIcon color={color} variant="light" size="sm">
                                {icon}
                              </ThemeIcon>
                              <Text size="sm">{file.name}</Text>
                              <Text size="xs" c="dimmed">({formatFileSize(file.size)})</Text>
                            </Group>
                          );
                        })}
                      </Stack>
                    </div>
                  </>
                )}

                {requiresAssignments && (
                  <>
                    <Divider />
                    <Paper
                      withBorder
                      p="md"
                      radius="md"
                      style={{
                        borderColor: assignments.length === 0
                          ? 'var(--mantine-color-orange-5)'
                          : 'var(--mantine-color-blue-5)',
                        borderWidth: 2,
                      }}
                    >
                      <Group justify="space-between" wrap="wrap" gap="sm">
                        <div>
                          <Group gap="xs">
                            <ThemeIcon color={assignments.length === 0 ? 'orange' : 'blue'} variant="light" radius="xl">
                              <IconUserCheck size={18} />
                            </ThemeIcon>
                            <Text fw={600} size="sm">
                              ITO Staff Assignments {assignments.length === 0 && <Text component="span" c="red">*</Text>}
                            </Text>
                          </Group>
                          <Text size="xs" c="dimmed" mt={4}>
                            {assignments.length === 0
                              ? 'Required — assign at least one ITO staff member before submitting.'
                              : `${assignments.length} assignment${assignments.length === 1 ? '' : 's'} will be saved with this reservation.`}
                          </Text>
                        </div>
                        <Button
                          onClick={openItoAssign}
                          leftSection={<IconUserCheck size={16} />}
                          color={assignments.length === 0 ? 'orange' : 'blue'}
                          variant={assignments.length === 0 ? 'filled' : 'light'}
                        >
                          {assignments.length === 0 ? 'Assign Staff' : 'Edit Assignments'}
                        </Button>
                      </Group>

                      {assignments.length > 0 && (
                        <Stack gap="xs" mt="sm">
                          {assignments.map((a, i) => (
                            <Paper key={i} withBorder p="xs" radius="sm" bg="light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-7))">
                              <Group gap="xs" wrap="nowrap">
                                <Badge
                                  size="xs"
                                  color={a.dutyType === 'SETUP' ? 'blue' : a.dutyType === 'TEARDOWN' ? 'orange' : 'grape'}
                                >
                                  {a.dutyType === 'TEARDOWN' ? 'PACK-UP' : a.dutyType}
                                </Badge>
                                {a.isOvertime && <Badge size="xs" color="green">OT</Badge>}
                                <Text size="xs" fw={500}>
                                  {new Date(a.dutyStart).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                                  {' → '}
                                  {new Date(a.dutyEnd).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                                </Text>
                              </Group>
                              {a.notes && (
                                <Text size="10px" c="dimmed" mt={2} pl={4} style={{ fontStyle: 'italic' }}>
                                  {a.notes}
                                </Text>
                              )}
                            </Paper>
                          ))}
                        </Stack>
                      )}
                    </Paper>
                  </>
                )}

                <Divider label="Security Verification" labelPosition="center" />

                <PasswordInput
                  label="Confirm Security Password / Signature"
                  placeholder="Enter your password to confirm submission"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.currentTarget.value);
                    if (passwordError) setPasswordError('');
                  }}
                  error={passwordError}
                  required
                  leftSection={<IconLock size={16} />}
                  description="Your NCST D-Forms password is required to submit this reservation."
                />
              </Stack>
            </Paper>
          </Box>
        )}

        {/* Navigation Buttons */}
        {isMobile ? (
          /* 📱 Mobile: stacked, full-width, malaking tap targets */
          <Stack gap="xs" mt="md">
            <Group grow gap="xs">
              <Button
                variant="default"
                onClick={prevStep}
                disabled={activeStep === 0 || submitting}
                type="button"
                size="md"
              >
                Back
              </Button>
              {activeStep === 3 ? (
                <Button
                  key="submit-btn"
                  type="submit"
                  loading={submitting}
                  color="blue"
                  size="md"
                >
                  {isRescheduleMode ? 'Submit Reschedule' : isEditing ? 'Resubmit' : 'Submit'}
                </Button>
              ) : (
                <Button
                  key="next-btn"
                  onClick={nextStep}
                  disabled={submitting}
                  color="blue"
                  type="button"
                  size="md"
                >
                  Next
                </Button>
              )}
            </Group>
            {!isRescheduleMode && (!isEditing || isDraftMode) && onSaveDraft && (
              <Button variant="light" color="violet" onClick={handleSaveDraftClick} disabled={submitting} type="button" size="md" fullWidth>
                Save as Draft
              </Button>
            )}
            <Button
              variant="light"
              color="red"
              onClick={handleLocalClose}
              disabled={submitting}
              type="button"
              size="md"
              fullWidth
            >
              Cancel
            </Button>
          </Stack>
        ) : (
          /* 💻 Desktop: dating layout */
          <Group justify="space-between" mt="xl">
            <Button variant="default" onClick={prevStep} disabled={activeStep === 0 || submitting} type="button">
              Back
            </Button>

            <Group gap="sm">
              {!isRescheduleMode && (!isEditing || isDraftMode) && onSaveDraft && (
                <Button variant="light" color="violet" onClick={handleSaveDraftClick} disabled={submitting} type="button">
                  Save as Draft
                </Button>
              )}
              <Button variant="filled" color="red" onClick={handleLocalClose} disabled={submitting} type="button">
                Cancel
              </Button>
              {activeStep === 3 ? (
                <Button key="submit-btn" type="submit" loading={submitting} color="blue">
                  {isRescheduleMode ? 'Submit Reschedule' : isEditing ? 'Resubmit Revision' : 'Submit Request'}
                </Button>
              ) : (
                <Button key="next-btn" onClick={nextStep} disabled={submitting} color="blue" type="button">
                  Next
                </Button>
              )}
            </Group>
          </Group>
        )}
      </form>

      <ITOAssignmentModal
        opened={itoAssignOpened}
        onClose={closeItoAssign}
        request={pseudoRequestForAssignment}
        currentUser={currentUser}
        mode="assign"
        prefillAssignments={assignments}
        onConfirm={(newAssignments) => {
          setAssignments(newAssignments);
          closeItoAssign();
        }}
      />

    </Modal>

    {/* 🆕 BOT Preemption Preview Modal */}
    <Modal
      opened={botPreviewOpened}
      onClose={() => {
        closeBotPreview();
        setPendingSubmitValues(null);
      }}
      title={
        <Group gap="xs">
          <IconAlertTriangle size={20} color="var(--mantine-color-orange-6)" />
          <Text fw={700} size="lg">BOT Request Conflict/s</Text>
        </Group>
      }
      size="lg"
      centered
    >
      <Stack gap="md">
        <Alert color="orange" icon={<IconAlertTriangle size={16} />}>
          <Text size="sm" mt={4}>
            To maintain the daily staffing capacity at 2 staffed events per day, the following
            events will be preempted. They will be notified via in-app + email.
          </Text>
        </Alert>

        {botPreview && botPreview.autoBump.length > 0 && (
          <Paper withBorder p="md" radius="md">
            <Text fw={600} size="sm" mb={8} c="red">
              This request overlaps with:
            </Text>
            <Stack gap="xs">
              {botPreview.autoBump.map(r => (
                <Paper key={r.reservationId} withBorder p="xs" radius="sm">
                  <Text size="sm" fw={600}>{r.referenceId}</Text>
                  <Text size="xs" c="dimmed">{r.eventName || '—'}</Text>
                  <Text size="xs" c="dimmed">
                    {new Date(r.dates[0]?.eventStart ?? '').toLocaleString()} –{' '}
                    {new Date(r.dates[0]?.eventEnd ?? '').toLocaleTimeString()}
                  </Text>
                  <Text size="xs" c="dimmed">
                    Requestor: {r.requestor.fname} {r.requestor.lname}
                  </Text>
                </Paper>
              ))}
            </Stack>
          </Paper>
        )}

        {botPreview && botPreview.picksNeeded > 0 && (
          <Paper withBorder p="md" radius="md">
            <Text fw={600} size="sm" mb={8} c="orange">
              Pick {botPreview.picksNeeded} to bump (staffing cap exceeded):
            </Text>
            <Stack gap="xs">
              {botPreview.pickCandidates.map(r => {
                const isSelected = selectedPickIds.includes(r.reservationId);
                return (
                  <UnstyledButton
                    key={r.reservationId}
                    onClick={() => {
                      setSelectedPickIds(prev => {
                        if (prev.includes(r.reservationId)) {
                          return prev.filter(id => id !== r.reservationId);
                        }
                        if (prev.length >= botPreview.picksNeeded) {
                          return prev;
                        }
                        return [...prev, r.reservationId];
                      });
                    }}
                    style={{ width: '100%' }}
                  >
                    <Paper
                      withBorder
                      p="xs"
                      radius="sm"
                      style={{
                        borderColor: isSelected ? 'var(--mantine-color-orange-5)' : undefined,
                        borderWidth: isSelected ? 2 : 1,
                        backgroundColor: isSelected ? 'var(--mantine-color-orange-0)' : undefined,
                      }}
                    >
                      <Group justify="space-between" wrap="nowrap">
                        <div style={{ flex: 1 }}>
                          <Text size="sm" fw={600}>{r.referenceId}</Text>
                          <Text size="xs" c="dimmed">{r.eventName || '—'}</Text>
                          <Text size="xs" c="dimmed">
                            {new Date(r.dates[0]?.eventStart ?? '').toLocaleString()} –{' '}
                            {new Date(r.dates[0]?.eventEnd ?? '').toLocaleTimeString()}
                          </Text>
                          <Text size="xs" c="dimmed">
                            Requestor: {r.requestor.fname} {r.requestor.lname}
                          </Text>
                        </div>
                        <Checkbox checked={isSelected} readOnly size="lg" />
                      </Group>
                    </Paper>
                  </UnstyledButton>
                );
              })}
            </Stack>
          </Paper>
        )}

        <Group justify="space-between" mt="md">
          <Button
            variant="light"
            color="gray"
            onClick={() => {
              closeBotPreview();
              setPendingSubmitValues(null);
            }}
          >
            Pick Different Date
          </Button>
          <Button
            color="violet"
            disabled={!!botPreview && botPreview.picksNeeded > selectedPickIds.length}
            loading={submitting}
            onClick={() => {
              if (!pendingSubmitValues) return;
              const allBumps = [
                ...(botPreview?.autoBump.map(r => r.reservationId) ?? []),
                ...selectedPickIds,
              ];
              setSubmitting(true);
              handleSubmit(pendingSubmitValues, allBumps);
              closeBotPreview();
            }}
          >
            Confirm BOT Request
          </Button>
        </Group>
      </Stack>
    </Modal>
  </>
  );
}

function getDepartmentColor(deptCode: string, index = 0): string {
  const colors: Record<string, string> = {
    'PSMO/FMO': 'blue',
    'ITO-MAIN': 'grape',
    'OP': 'green',
    'OSA': 'orange',
    'CDO': 'teal',
    'OCM': 'teal',
    'SAFETY-SECURITY': 'red',
    'HRD': 'pink',
    'ACAD': 'indigo',
  };
  if (colors[deptCode]) return colors[deptCode];

  // 🆕 Rotate through palette for unknown depts so each gets a distinct color
  const palette = ['blue', 'grape', 'green', 'teal', 'orange', 'cyan', 'violet', 'lime', 'pink', 'indigo'];
  return palette[index % palette.length];
}