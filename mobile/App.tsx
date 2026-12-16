import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Alert, AlertProvider } from './AppAlert';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError, BirthdayMonth, Dashboard, Leave, User } from './api';
import { CalendarScreen, ReportsScreen } from './Extras';
import { ContributionsScreen } from './ContributionsScreen';
import { WorkDayScreen } from './WorkDayScreen';
import { RegisterScreen } from './RegisterScreen';
import { UsersScreen } from './UsersScreen';
import { LeaveHistory } from './LeaveHistory';
import { LeaveFilters, LeaveFilterValues, emptyLeaveFilters } from './LeaveFilters';
import { LeaveDateInput } from './LeaveDateInput';
import { StartupScreen } from './StartupScreen';
import { ThemeProvider, useTheme } from './theme';

type Tab = 'home' | 'time' | 'calendar' | 'leaves' | 'profile' | 'reports' | 'contributions' | 'users';
type Icon = React.ComponentProps<typeof Ionicons>['name'];
type LeaveDuration = 'FULL_DAY' | 'HALF_DAY_MORNING' | 'HALF_DAY_AFTERNOON';
const TOKEN_KEY = 'gereo_session';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const validDate = (value: string) => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); if (!match) return false; const [, year, month, day] = match.map(Number); const date = new Date(year, month - 1, day, 12); return year >= 2000 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day; };
const hours = (n: number) => `${Math.floor(Math.abs(n) / 60)}h${String(Math.abs(n) % 60).padStart(2, '0')}`;
const dateFr = (date: string) => { const d = new Date(`${date.slice(0, 10)}T12:00:00`); return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }); };
const message = (err: unknown) => err instanceof Error ? err.message : 'Une erreur est survenue.';
const durationLabel = (value?: string) => ({ FULL_DAY: 'journée entière', HALF_DAY_MORNING: 'matin', HALF_DAY_AFTERNOON: 'après-midi' } as Record<string, string>)[value ?? ''] ?? 'journée entière';

function Button({ title, onPress, disabled = false, secondary = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  const { palette } = useTheme();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, { backgroundColor: secondary ? palette.primarySoft : palette.primaryStrong }, disabled && { opacity: 0.55 }]}><Text style={[s.buttonText, { color: secondary ? palette.primary : palette.onPrimary }]}>{title}</Text></Pressable>;
}
function Field({ label, value, onChangeText, placeholder, secureTextEntry, keyboardType, autoCapitalize }: { label: string; value: string; onChangeText: (v: string) => void; placeholder?: string; secureTextEntry?: boolean; keyboardType?: 'default' | 'email-address' | 'numbers-and-punctuation'; autoCapitalize?: 'none' | 'sentences' }) {
  return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} style={s.input} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#9aa3b4" secureTextEntry={secureTextEntry} keyboardType={keyboardType} autoCapitalize={autoCapitalize ?? 'none'} /></View>;
}
function BadgeIcon({ name, tint, bg }: { name: Icon; tint?: string; bg?: string }) {
  const { palette } = useTheme();
  return <View style={[s.badgeIcon, { backgroundColor: bg ?? palette.primarySoft }]}><Ionicons name={name} size={21} color={tint ?? palette.primary} /></View>;
}
function ErrorBox({ text, retry }: { text: string; retry?: () => void }) { return <View style={s.errorBox}><Text style={s.errorText}>{text}</Text>{retry && <Pressable onPress={retry} accessibilityRole="button"><Text style={s.link}>Réessayer</Text></Pressable>}</View>; }
function LoginScrollView({ children }: { children: React.ReactNode }) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
    return () => subscription.remove();
  }, []);
  return <ScrollView ref={scrollRef} contentContainerStyle={s.loginContent} keyboardShouldPersistTaps="handled">{children}</ScrollView>;
}
function DurationChoice({ label, value, onChange }: { label: string; value: LeaveDuration; onChange: (value: LeaveDuration) => void }) {
  const options: [LeaveDuration, string][] = [['FULL_DAY', 'Journée entière'], ['HALF_DAY_MORNING', 'Matin'], ['HALF_DAY_AFTERNOON', 'Après-midi']];
  return <View style={{ marginTop: 16 }}><Text style={s.label}>{label}</Text><View style={s.choiceRow}>{options.map(([key, title]) => <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: value === key }} onPress={() => onChange(key)} style={[s.choice, value === key && s.choiceActive]}><Text style={[s.choiceText, value === key && s.choiceTextActive]}>{title}</Text></Pressable>)}</View></View>;
}

function ThemeToggle() {
  const { mode, palette, toggle } = useTheme();
  const clair = mode === 'clair';
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={clair ? 'Revenir au thème standard' : 'Activer le thème clair'}
    accessibilityHint={clair ? 'Rétablit les couleurs d’origine de Gère-O.' : 'Éclaircit le fond et les accents de l’application.'}
    onPress={toggle}
    style={({ pressed }) => [s.themeToggle, { backgroundColor: palette.primarySoft }, pressed && { opacity: 0.7 }]}
  >
    <Ionicons name={clair ? 'sunny' : 'sunny-outline'} size={20} color={palette.primary} />
  </Pressable>;
}

export default function App() {
  return <SafeAreaProvider><ThemeProvider><AlertProvider><AppContent /></AlertProvider></ThemeProvider></SafeAreaProvider>;
}

function AppContent() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [introFinished, setIntroFinished] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState(''); const [busy, setBusy] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [workDirty, setWorkDirty] = useState(false); const [workSaving, setWorkSaving] = useState(false);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [birthdays, setBirthdays] = useState<BirthdayMonth | null>(null);
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [loading, setLoading] = useState(false); const [loadError, setLoadError] = useState('');
  const [startDate, setStartDate] = useState(today()); const [endDate, setEndDate] = useState(today()); const [reason, setReason] = useState('');
  const [leaveType, setLeaveType] = useState<'PAID' | 'UNPAID' | 'HOLIDAY'>('PAID'); const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [startDuration, setStartDuration] = useState<LeaveDuration>('FULL_DAY'); const [endDuration, setEndDuration] = useState<LeaveDuration>('FULL_DAY');
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [leaveBalanceReady, setLeaveBalanceReady] = useState(false);
  const [leaveFilters, setLeaveFilters] = useState<LeaveFilterValues>(emptyLeaveFilters); const [leaveFiltersOpen, setLeaveFiltersOpen] = useState(false);
  const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const leaveOperation = useRef(false);
  const { palette } = useTheme();

  useEffect(() => { const timer = setTimeout(() => setIntroFinished(true), 1800); return () => clearTimeout(timer); }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || tab !== 'time' || !token || !user) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (workSaving) return true;
      if (workDirty) Alert.alert('Modifications non enregistrées', 'Revenir à l’accueil abandonnera vos horaires non enregistrés.', [{ text: 'Continuer à modifier', style: 'cancel' }, { text: 'Quitter', style: 'destructive', onPress: () => setTab('home') }]);
      else setTab('home');
      return true;
    });
    return () => listener.remove();
  }, [tab, token, user, workDirty, workSaving]);

  const restore = useCallback(async () => {
    setBooting(true); setRestoreError('');
    try { const saved = await SecureStore.getItemAsync(TOKEN_KEY); if (saved) { const me = await api<User>('/auth/me', saved); setToken(saved); setUser(me); } }
    catch (err) { if (err instanceof ApiError && err.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY); else setRestoreError(message(err)); }
    finally { setBooting(false); }
  }, []);
  useEffect(() => { void restore(); }, [restore]);

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true); setLoadError('');
    try {
      const [dash, requests] = await Promise.all([api<Dashboard>('/dashboard', token), api<Leave[]>('/leaves', token)]);
      // Le solde est préchargé avant le suivi mois par mois pour éviter deux accréditions simultanées.
      await api('/leaves/balance', token);
      setDashboard(dash); setLeaves(requests); setLeaveBalanceReady(true); setBalanceRevision(n => n + 1);
    } catch (err) { setLoadError(err instanceof ApiError && err.status === 401 ? 'Votre session a expiré. Déconnectez-vous puis reconnectez-vous.' : message(err)); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => { if (token) void refresh(); }, [token, refresh]);

  useEffect(() => {
    if (!token) { setBirthdays(null); return; }
    let cancelled = false;
    api<BirthdayMonth>('/birthdays/current-month', token)
      .then((data) => { if (!cancelled) setBirthdays(data); })
      .catch(() => { if (!cancelled) setBirthdays(null); });
    return () => { cancelled = true; };
  }, [token]);

  async function login() {
    if (!email.trim() || !password) { setAuthError('Saisissez votre adresse e-mail et votre mot de passe.'); return; }
    setBusy(true); setAuthError('');
    try { const result = await api<{ accessToken: string; user: User }>('/auth/login', null, { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) }); await SecureStore.setItemAsync(TOKEN_KEY, result.accessToken); setToken(result.accessToken); setUser(result.user); setPassword(''); }
    catch (err) { setAuthError(message(err)); } finally { setBusy(false); }
  }
  async function logout() { await SecureStore.deleteItemAsync(TOKEN_KEY); resetLeaveForm(); setLeaveFilters(emptyLeaveFilters()); setLeaveFiltersOpen(false); setToken(null); setUser(null); setDashboard(null); setLeaves([]); setLeaveBalanceReady(false); setTab('home'); setLoadError(''); }
  function navigate(next: Tab) {
    if (next === tab || workSaving) return;
    if (tab === 'time' && workDirty) { Alert.alert('Modifications non enregistrées', 'Changer d’onglet abandonnera vos horaires non enregistrés.', [{ text: 'Continuer à modifier', style: 'cancel' }, { text: 'Quitter', style: 'destructive', onPress: () => setTab(next) }]); return; }
    setTab(next);
  }
  function resetLeaveForm() { setShowLeaveForm(false); setEditingLeaveId(null); setReason(''); setStartDate(today()); setEndDate(today()); setLeaveType('PAID'); setStartDuration('FULL_DAY'); setEndDuration('FULL_DAY'); }
  function editLeave(item: Leave) {
    const allowed = (value?: string): LeaveDuration => value === 'HALF_DAY_MORNING' || value === 'HALF_DAY_AFTERNOON' ? value : 'FULL_DAY';
    setEditingLeaveId(item.id); setLeaveType(item.leaveType === 'HOLIDAY' ? 'HOLIDAY' : item.leaveType === 'UNPAID' ? 'UNPAID' : 'PAID'); setStartDate(item.startDate.slice(0, 10)); setEndDate(item.endDate.slice(0, 10)); setReason(item.reason); setStartDuration(allowed(item.startDurationType ?? item.durationType)); setEndDuration(allowed(item.endDurationType ?? item.durationType)); setShowLeaveForm(true); scrollRef.current?.scrollTo({ y: 0, animated: true });
  }
  function cancelLeave(item: Leave) {
    Alert.alert('Annuler ce congé ?', 'La demande sera annulée et le solde sera recalculé par le serveur.', [ { text: 'Retour', style: 'cancel' }, { text: 'Annuler la demande', style: 'destructive', onPress: () => { void (async () => { if (leaveOperation.current) return; leaveOperation.current = true; setBusy(true); try { await api(`/leaves/${encodeURIComponent(item.id)}`, token, { method: 'DELETE' }); if (editingLeaveId === item.id) resetLeaveForm(); await refresh(); Alert.alert('Demande annulée', 'La demande de congé a été annulée.'); } catch (err) { if (!(err instanceof ApiError) || err.status >= 500) { await refresh(); Alert.alert('Résultat non confirmé', 'L’annulation a peut-être été enregistrée. Vérifiez l’état de la demande avant de réessayer.'); } else Alert.alert('Annulation impossible', message(err)); } finally { leaveOperation.current = false; setBusy(false); } })(); } } ]);
  }
  function validateLeave(item: Leave) {
    Alert.alert('Valider définitivement ?', 'Après validation, cette demande ne pourra plus être modifiée depuis l’application.', [{ text: 'Retour', style: 'cancel' }, { text: 'Valider', onPress: () => { void (async () => { if (!token || leaveOperation.current) return; leaveOperation.current = true; setBusy(true); try { await api(`/leaves/${encodeURIComponent(item.id)}/validate`, token, { method: 'PATCH' }); if (editingLeaveId === item.id) resetLeaveForm(); await refresh(); Alert.alert('Demande validée', 'La validation définitive a été enregistrée.'); } catch (err) { if (!(err instanceof ApiError) || err.status >= 500) { await refresh(); Alert.alert('Résultat non confirmé', 'Vérifiez l’état de la demande avant de réessayer.'); } else Alert.alert('Validation impossible', err.message); } finally { leaveOperation.current = false; setBusy(false); } })(); } }]);
  }
  async function createLeave() {
    if (!token || leaveOperation.current) return;
    if (!validDate(startDate) || !validDate(endDate) || !reason.trim() || endDate < startDate) { Alert.alert('Vérifiez la demande', 'Indiquez un motif et des dates valides au format AAAA-MM-JJ.'); return; }
    const existing = editingLeaveId ? leaves.find(item => item.id === editingLeaveId) : undefined;
    if (editingLeaveId && (!existing || (existing.leaveType === 'HOLIDAY') !== (leaveType === 'HOLIDAY'))) { Alert.alert('Modification impossible', 'Le passage entre jour férié et congé risque de fausser le solde. Annulez la demande puis créez-en une nouvelle si nécessaire.'); return; }
    leaveOperation.current = true; setBusy(true);
    try { await api(editingLeaveId ? `/leaves/${encodeURIComponent(editingLeaveId)}` : '/leaves', token, { method: editingLeaveId ? 'PATCH' : 'POST', body: JSON.stringify({ leaveType, reason: reason.trim(), startDate, endDate, startDurationType: startDuration, endDurationType: startDate === endDate ? startDuration : endDuration }) }); resetLeaveForm(); await refresh(); Alert.alert('Bien enregistré', 'Votre demande de congé a bien été enregistrée.'); }
    catch (err) { if (!(err instanceof ApiError) || err.status >= 500) { await refresh(); Alert.alert('Résultat non confirmé', 'La demande a peut-être été enregistrée. Vérifiez son état dans l’historique avant de réessayer.'); } else Alert.alert('Enregistrement impossible', message(err)); } finally { leaveOperation.current = false; setBusy(false); }
  }
  if (booting || !introFinished) return <StartupScreen />;
  if ((!user || !token) && registering) return <RegisterScreen onBack={() => setRegistering(false)} onRegistered={registeredEmail => { setEmail(registeredEmail); setPassword(''); setAuthError(''); setRegistering(false); Alert.alert('Compte créé', 'Vous pouvez maintenant vous connecter avec votre adresse e-mail et votre mot de passe.'); }} />;
  if (!user || !token) return <SafeAreaView style={[s.screen, { backgroundColor: palette.background }]}><StatusBar style="dark" /><View style={s.loginTheme}><ThemeToggle /></View><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><LoginScrollView><Image source={require("./assets/gereo-logo.png")} style={[s.logo, { backgroundColor: palette.primaryStrong }]} accessibilityIgnoresInvertColors /><Text style={s.brand}>gère-o<Text style={{ color: palette.primary }}>.</Text></Text><Text style={s.loginTitle}>Votre temps, tout simplement.</Text><Text style={s.description}>Retrouvez vos horaires et vos congés, où que vous soyez.</Text><View style={[s.loginCard, { backgroundColor: palette.surface, borderColor: palette.border }]}><Text style={s.sectionTitle}>Bon retour 👋</Text><Text style={s.muted}>Connectez-vous à votre espace personnel.</Text>{!!restoreError && <ErrorBox text={restoreError} retry={() => void restore()} />}{!!authError && <ErrorBox text={authError} />}<Field label="Adresse e-mail" value={email} onChangeText={setEmail} placeholder="vous@exemple.com" keyboardType="email-address" /><Field label="Mot de passe" value={password} onChangeText={setPassword} placeholder="Votre mot de passe" secureTextEntry /><Button title={busy ? 'Connexion…' : 'Se connecter'} onPress={() => void login()} disabled={busy} /><Pressable accessibilityRole="button" onPress={() => { setAuthError(''); setRegistering(true); }} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center', marginTop: 8 }}><Text style={s.link}>Créer un compte</Text></Pressable><Text style={s.loginFoot}>Votre compte est le même que sur Gère-O web.</Text></View></LoginScrollView></KeyboardAvoidingView></SafeAreaView>;

  const tabs: { key: Tab; label: string; icon: Icon }[] = [{ key: 'home', label: 'Accueil', icon: 'grid-outline' }, { key: 'time', label: 'Horaires', icon: 'time-outline' }, { key: 'calendar', label: 'Calendrier', icon: 'calendar-outline' }, { key: 'leaves', label: 'Congés', icon: 'leaf-outline' }, { key: 'profile', label: 'Profil', icon: 'person-outline' }];
  const percent = dashboard?.week.expectedMinutes ? Math.min(100, Math.round(dashboard.week.workedMinutes / dashboard.week.expectedMinutes * 100)) : 0;
  const filteredLeaves = leaves.filter(item => (!leaveFilters.start || item.endDate.slice(0, 10) >= leaveFilters.start) && (!leaveFilters.end || item.startDate.slice(0, 10) <= leaveFilters.end) && (!leaveFilters.status || item.status === leaveFilters.status) && (!leaveFilters.reason || item.reason.toLocaleLowerCase('fr').includes(leaveFilters.reason.toLocaleLowerCase('fr'))));
  return <SafeAreaView style={[s.screen, { backgroundColor: palette.background }]}><StatusBar style="dark" /><View style={[s.header, { borderColor: palette.border }]}><View style={s.headerBrand}><Image source={require("./assets/gereo-logo.png")} style={[s.miniLogo, { backgroundColor: palette.primaryStrong }]} accessibilityIgnoresInvertColors /><Text style={[s.headerBrandText, { color: palette.text }]}>gère-o<Text style={{ color: palette.primary }}>.</Text></Text></View><View style={s.headerActions}><ThemeToggle /><View style={[s.avatar, { backgroundColor: palette.primarySoft }]}><Text style={[s.avatarText, { color: palette.primary }]}>{user.firstName?.charAt(0)}{user.lastName?.charAt(0)}</Text></View></View></View><ScrollView ref={scrollRef} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={palette.primary} />}>
    {tab === 'home' && <><Text style={s.overline}>VOTRE ESPACE PERSONNEL</Text><Text style={s.pageTitle}>Bonjour, {user.firstName} 👋</Text><Text style={s.subtitle}>Voici un aperçu de votre activité.</Text>{!!loadError && <ErrorBox text={loadError} retry={() => void refresh()} />}{loading && !dashboard && <ActivityIndicator color={palette.primary} style={{ margin: 24 }} />}{dashboard && <><View style={[s.hero, { backgroundColor: palette.hero }]}><View style={s.rowBetween}><Text style={[s.heroLabel, { color: palette.heroSoft }]}>CETTE SEMAINE</Text><Ionicons name="sparkles-outline" size={20} color={palette.heroSoft} /></View><Text style={s.heroValue}>{hours(dashboard.week.workedMinutes)}</Text><Text style={[s.heroSub, { color: palette.heroSoft }]}>travaillées sur {hours(dashboard.week.expectedMinutes)} prévues</Text><View style={s.progress}><View style={[s.progressFill, { width: `${percent}%` }]} /></View><View style={s.rowBetween}><Text style={[s.heroSmall, { color: palette.heroSoft }]}>{dashboard.week.recordedDays} jour(s) renseigné(s)</Text><Text style={[s.heroSmall, { color: palette.heroSoft }]}>{percent} %</Text></View></View><View style={s.sectionRow}><Text style={s.sectionTitle}>En un coup d’œil</Text></View><View style={s.metrics}><View style={s.metric}><BadgeIcon name="sunny-outline" tint="#bf7621" bg="#fff4df" /><Text style={s.metricValue}>{hours(dashboard.today.workedMinutes)}</Text><Text style={s.metricLabel}>Aujourd'hui</Text></View><View style={s.metric}><BadgeIcon name="leaf-outline" tint="#348c6b" bg="#e8f6ef" /><Text style={s.metricValue}>{dashboard.leaves.availableDays} <Text style={s.metricUnit}>jours</Text></Text><Text style={s.metricLabel}>Congés disponibles</Text></View></View>{birthdays && birthdays.items.length > 0 && <><View style={s.sectionRow}><Text style={s.sectionTitle}>Anniversaires du mois</Text><Text style={s.mutedSmall}>{birthdays.monthLabel}</Text></View>{birthdays.items.map((item) => <View key={item.id} style={s.actionRow}><BadgeIcon name="gift-outline" tint="#b45309" bg="#fff4df" /><View style={s.flex}><Text style={s.actionTitle}>{item.name}</Text><Text style={s.mutedSmall}>Le {item.day}</Text></View>{item.isToday && <View style={s.role}><Text style={s.roleText}>Aujourd’hui</Text></View>}</View>)}</>}<View style={s.sectionRow}><Text style={s.sectionTitle}>Actions rapides</Text></View><Pressable style={s.actionRow} onPress={() => setTab('time')}><BadgeIcon name="time-outline" /><View style={s.flex}><Text style={s.actionTitle}>Renseigner mes horaires</Text><Text style={s.mutedSmall}>Gardez votre journée à jour</Text></View><Ionicons name="chevron-forward" size={18} color="#9ba4b4" /></Pressable><Pressable style={s.actionRow} onPress={() => { setTab('leaves'); setShowLeaveForm(true); }}><BadgeIcon name="calendar-outline" bg="#eaf4fc" tint="#4285b7" /><View style={s.flex}><Text style={s.actionTitle}>Demander un congé</Text><Text style={s.mutedSmall}>Planifiez votre prochaine pause</Text></View><Ionicons name="chevron-forward" size={18} color="#9ba4b4" /></Pressable></>}</>}
    {tab === 'time' && <WorkDayScreen token={token} onSaved={() => void refresh()} onDirtyChange={setWorkDirty} onSavingChange={setWorkSaving} />}
    {tab === 'leaves' && <><Text style={s.overline}>PRENDRE DU TEMPS POUR SOI</Text><Text style={s.pageTitle}>Mes congés</Text><Text style={s.subtitle}>Toutes vos demandes au même endroit.</Text>{!!loadError && <ErrorBox text={loadError} retry={() => void refresh()} />}{dashboard && <View style={[s.leaveBalance, { backgroundColor: palette.hero }]}><View><Text style={[s.heroLabel, { color: palette.heroSoft }]}>SOLDE DISPONIBLE</Text><Text style={s.heroValue}>{dashboard.leaves.availableDays} <Text style={s.heroUnit}>jours</Text></Text><Text style={[s.heroSub, { color: palette.heroSoft }]}>{dashboard.leaves.pendingDays} jour(s) en attente</Text></View><Ionicons name="leaf-outline" color={palette.heroSoft} size={36} /></View>}{leaveBalanceReady ? <LeaveHistory token={token} leaves={leaves} revision={balanceRevision} onChanged={() => void refresh()} /> : <ActivityIndicator color={palette.primary} style={{ margin: 24 }} />}<View style={s.sectionRow}><Text style={s.sectionTitle}>Mes demandes</Text><Pressable onPress={() => { if (showLeaveForm) resetLeaveForm(); else { resetLeaveForm(); setShowLeaveForm(true); } }} accessibilityRole="button"><Text style={s.link}>{showLeaveForm ? 'Annuler' : '+ Nouvelle'}</Text></Pressable></View>{showLeaveForm && <View style={s.formCard}>{editingLeaveId && <Text style={s.sectionTitle}>Modifier la demande</Text>}<Text style={s.label}>Type de congé</Text><View style={s.choiceRow}>{([['PAID', 'Payé'], ['UNPAID', 'Non payé'], ['HOLIDAY', 'Férié']] as const).map(([value, label]) => <Pressable key={value} onPress={() => { const existing = editingLeaveId && leaves.find(item => item.id === editingLeaveId); if (existing && (existing.leaveType === 'HOLIDAY') !== (value === 'HOLIDAY')) { Alert.alert('Changement de type indisponible', 'Pour préserver le solde, annulez cette demande puis créez-en une nouvelle si nécessaire.'); return; } setLeaveType(value); }} accessibilityRole="radio" accessibilityState={{ checked: leaveType === value }} style={[s.choice, leaveType === value && s.choiceActive]}><Text style={[s.choiceText, leaveType === value && s.choiceTextActive]}>{label}</Text></Pressable>)}</View><LeaveDateInput label="Date de début" value={startDate} onChange={setStartDate} /><LeaveDateInput label="Date de fin" value={endDate} onChange={setEndDate} /><DurationChoice label={startDate === endDate ? 'Durée du congé' : 'Premier jour'} value={startDuration} onChange={setStartDuration} />{startDate !== endDate && <DurationChoice label="Dernier jour" value={endDuration} onChange={setEndDuration} />}<Field label="Motif" value={reason} onChangeText={setReason} placeholder="Motif de votre demande" autoCapitalize="sentences" /><Button title={busy ? 'Enregistrement…' : editingLeaveId ? 'Enregistrer les modifications' : 'Envoyer ma demande'} onPress={() => void createLeave()} disabled={busy || loading || !!loadError} /></View>}<Pressable accessibilityRole="button" accessibilityState={{ expanded: leaveFiltersOpen }} onPress={() => setLeaveFiltersOpen(v => !v)} style={s.leaveFilterButton}><Text style={s.link}>{leaveFiltersOpen ? 'Masquer les filtres' : Object.values(leaveFilters).some(Boolean) ? 'Filtres actifs' : 'Filtrer les demandes'}</Text><Ionicons name={leaveFiltersOpen ? 'chevron-up' : 'options-outline'} size={18} color="#7040d8" /></Pressable>{leaveFiltersOpen && <LeaveFilters initial={leaveFilters} onApply={values => { setLeaveFilters(values); setLeaveFiltersOpen(false); }} />}{!loading && !loadError && filteredLeaves.length === 0 && <View style={s.empty}><BadgeIcon name="calendar-outline" /><Text style={s.actionTitle}>{leaves.length ? 'Aucune demande correspondante' : 'Aucune demande pour le moment'}</Text><Text style={s.muted}>{leaves.length ? 'Modifiez ou réinitialisez les filtres.' : 'Votre prochaine pause commence ici.'}</Text></View>}{filteredLeaves.map(item => <View key={item.id} style={s.leaveItem}><View style={s.rowBetween}><Text style={s.actionTitle}>{item.leaveType === 'PAID' ? 'Congé payé' : item.leaveType === 'UNPAID' ? 'Congé non payé' : 'Jour férié'}</Text><Text style={s.status}>{({ PENDING: 'En attente', APPROVED: 'Approuvé', REJECTED: 'Refusé', CANCELLED: 'Annulé' } as Record<string, string>)[item.status] ?? item.status}</Text></View><Text style={s.mutedSmall}>{dateFr(item.startDate)} → {dateFr(item.endDate)} · {item.durationDays} j</Text><Text style={s.mutedSmall}>{item.startDate.slice(0, 10) === item.endDate.slice(0, 10) ? durationLabel(item.startDurationType ?? item.durationType) : `${durationLabel(item.startDurationType ?? item.durationType)} ? ${durationLabel(item.endDurationType ?? item.durationType)}`}</Text><Text style={s.leaveReason}>{item.reason}</Text>{item.validated && <Text style={s.mutedSmall}>Validation définitive</Text>}{!item.validated && item.status !== 'CANCELLED' && <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}><Pressable accessibilityRole="button" disabled={busy || loading} onPress={() => editLeave(item)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={s.link}>Modifier</Text></Pressable><Pressable accessibilityRole="button" disabled={busy || loading} onPress={() => cancelLeave(item)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: '#a34040', fontSize: 13, fontWeight: '700' }}>Annuler</Text></Pressable><Pressable accessibilityRole="button" disabled={busy || loading} onPress={() => validateLeave(item)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={s.link}>Valider</Text></Pressable></View>}</View>)}</>}
    {tab === 'calendar' && <CalendarScreen token={token} />}
    {tab === 'users' && user.role === 'ADMIN' && <UsersScreen token={token} onBack={() => setTab('profile')} />}
    {tab === 'contributions' && <ContributionsScreen token={token} user={user} onBack={() => setTab('profile')} />}
    {tab === 'reports' && <><Pressable onPress={() => setTab('profile')} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={s.link}>‹ Retour au profil</Text></Pressable><ReportsScreen token={token} /></>}
    {tab === 'profile' && <><Text style={s.overline}>MON ESPACE</Text><Text style={s.pageTitle}>Mon profil</Text><Text style={s.subtitle}>Vos informations personnelles.</Text><View style={s.profileCard}><View style={s.largeAvatar}><Text style={s.largeAvatarText}>{user.firstName?.charAt(0)}{user.lastName?.charAt(0)}</Text></View><Text style={s.sectionTitle}>{user.firstName} {user.lastName}</Text><Text style={s.muted}>{user.email}</Text><View style={s.role}><Text style={s.roleText}>{({ EMPLOYEE: 'Collaborateur', MANAGER: 'Manager', ADMIN: 'Administrateur' } as Record<string, string>)[user.role] ?? user.role}</Text></View></View><Pressable style={s.actionRow} onPress={() => setTab('reports')} accessibilityRole="button"><BadgeIcon name="document-text-outline" /><View style={s.flex}><Text style={s.actionTitle}>Mes rapports</Text><Text style={s.mutedSmall}>Bilan mensuel et historique</Text></View><Ionicons name="chevron-forward" size={18} color="#9ba4b4" /></Pressable><Pressable style={s.actionRow} onPress={() => setTab('contributions')} accessibilityRole="button"><BadgeIcon name="wallet-outline" bg="#eaf4fc" tint="#4285b7" /><View style={s.flex}><Text style={s.actionTitle}>Cotisations</Text><Text style={s.mutedSmall}>Ma situation et la caisse commune</Text></View><Ionicons name="chevron-forward" size={18} color="#9ba4b4" /></Pressable>{user.role === 'ADMIN' && <Pressable style={s.actionRow} onPress={() => setTab('users')} accessibilityRole="button"><BadgeIcon name="people-outline" bg="#e7f6ee" tint="#308966" /><View style={s.flex}><Text style={s.actionTitle}>Utilisateurs</Text><Text style={s.mutedSmall}>Consulter les comptes de l’équipe</Text></View><Ionicons name="chevron-forward" size={18} color="#9ba4b4" /></Pressable>}<Button title="Se déconnecter" onPress={() => void logout()} secondary /><Text style={s.loginFoot}>Gère-O mobile · Votre temps, en toute simplicité.</Text></>}
  </ScrollView><View style={[s.nav, { backgroundColor: palette.surface, borderColor: palette.border }]}>{tabs.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: tab === item.key, disabled: workSaving }} disabled={workSaving} onPress={() => navigate(item.key)} style={s.navItem}><Ionicons name={item.icon} size={22} color={tab === item.key ? palette.primary : '#97a0b0'} /><Text style={[s.navText, tab === item.key && s.navActive, tab === item.key && { color: palette.primary }]}>{item.label}</Text></Pressable>)}</View></SafeAreaView>;
}

const s = StyleSheet.create({
  leaveFilterButton: { minHeight: 48, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, backgroundColor: '#eee9fa', borderRadius: 12, marginVertical: 12 },
  screen: { flex: 1, backgroundColor: '#f7f8fc' }, center: { flex: 1, backgroundColor: '#f7f8fc', justifyContent: 'center', alignItems: 'center', gap: 12 }, flex: { flex: 1 },
  loginContent: { flexGrow: 1, justifyContent: 'center', padding: 24, paddingVertical: 48 }, logo: { width: 52, height: 52, borderRadius: 17, backgroundColor: '#7545d8', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }, brand: { fontSize: 24, fontWeight: '800', color: '#1c2235', marginBottom: 28 }, loginTitle: { fontSize: 32, lineHeight: 40, fontWeight: '800', color: '#1c2235', letterSpacing: -1 }, description: { fontSize: 15, lineHeight: 23, color: '#778195', marginTop: 12, marginBottom: 28 }, loginCard: { backgroundColor: '#fff', borderWidth: 1, borderRadius: 24, padding: 24, gap: 8 }, loginFoot: { color: '#9aa3b4', textAlign: 'center', fontSize: 12, lineHeight: 18, marginTop: 16 },
  header: { paddingHorizontal: 24, paddingVertical: 12, borderBottomWidth: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, headerBrand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, miniLogo: { width: 30, height: 30, backgroundColor: '#7545d8', borderRadius: 10, alignItems: 'center', justifyContent: 'center' }, headerBrandText: { color: '#20253a', fontSize: 20, fontWeight: '800' }, headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 }, themeToggle: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, loginTheme: { position: 'absolute', top: 8, right: 24, zIndex: 2 }, avatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#eee8fb', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#7040d8', fontWeight: '700', fontSize: 13 }, content: { padding: 24, paddingTop: 20, paddingBottom: 40 }, overline: { color: '#936fe0', fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 }, pageTitle: { fontSize: 27, fontWeight: '800', color: '#20253a', letterSpacing: -0.8 }, subtitle: { color: '#8490a2', fontSize: 14, marginTop: 6, marginBottom: 24 },
  hero: { backgroundColor: '#6f43cc', borderRadius: 24, padding: 24 }, heroLabel: { color: '#d8c9fa', fontSize: 10, fontWeight: '700', letterSpacing: 1 }, heroValue: { color: '#fff', fontSize: 38, fontWeight: '800', letterSpacing: -1, marginTop: 12 }, heroUnit: { fontSize: 18 }, heroSub: { color: '#e5daf9', fontSize: 13, marginTop: 4 }, progress: { height: 7, backgroundColor: '#ffffff35', borderRadius: 8, marginTop: 24, marginBottom: 12, overflow: 'hidden' }, progressFill: { height: 7, backgroundColor: '#fff', borderRadius: 8 }, heroSmall: { color: '#e5daf9', fontSize: 11 }, rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, sectionRow: { marginTop: 28, marginBottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, sectionTitle: { color: '#242a3d', fontSize: 18, fontWeight: '700' }, metrics: { flexDirection: 'row', gap: 12 }, metric: { flex: 1, backgroundColor: '#fff', borderRadius: 20, padding: 16, minHeight: 142 }, badgeIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, metricValue: { color: '#252b3e', fontSize: 24, fontWeight: '800', marginTop: 12 }, metricUnit: { fontSize: 13, fontWeight: '600' }, metricLabel: { color: '#8792a4', fontSize: 11, marginTop: 4 },
  actionRow: { backgroundColor: '#fff', borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 }, actionTitle: { color: '#292f42', fontSize: 14, fontWeight: '700' }, mutedSmall: { color: '#8a95a6', fontSize: 12, marginTop: 4 }, muted: { color: '#8792a4', fontSize: 13, lineHeight: 20 }, link: { color: '#7040d8', fontSize: 13, fontWeight: '700' }, infoCard: { backgroundColor: '#fff', padding: 16, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 28 }, infoValue: { color: '#7040d8', fontSize: 20, fontWeight: '800' }, formHint: { color: '#8993a4', fontSize: 12, lineHeight: 18, marginTop: 8, marginBottom: 12 }, formCard: { backgroundColor: '#fff', borderRadius: 20, padding: 20, marginTop: 8, marginBottom: 16 }, field: { marginTop: 12, marginBottom: 4 }, label: { color: '#444d60', fontSize: 12, fontWeight: '700', marginBottom: 8 }, input: { minHeight: 50, borderWidth: 1, borderColor: '#e8eaf1', backgroundColor: '#fafbfe', borderRadius: 12, paddingHorizontal: 14, fontSize: 15, color: '#252b3e' }, button: { backgroundColor: '#7545d8', minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 16, paddingHorizontal: 16 }, buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' }, buttonSecondary: { backgroundColor: '#eee9fa' }, buttonSecondaryText: { color: '#7040d8' }, errorBox: { backgroundColor: '#fff0ef', borderRadius: 14, padding: 14, marginVertical: 12, gap: 8 }, errorText: { color: '#a34040', fontSize: 13, lineHeight: 19 },
  leaveBalance: { backgroundColor: '#6f43cc', padding: 24, borderRadius: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, choiceRow: { flexDirection: 'row', gap: 8, marginBottom: 4 }, choice: { flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#e8eaf1', alignItems: 'center' }, choiceActive: { borderColor: '#7545d8', backgroundColor: '#f3efff' }, choiceText: { color: '#697387', fontSize: 13 }, choiceTextActive: { color: '#7040d8', fontWeight: '700' }, empty: { alignItems: 'center', backgroundColor: '#fff', borderRadius: 20, padding: 24, gap: 8 }, leaveItem: { backgroundColor: '#fff', borderRadius: 18, padding: 16, marginBottom: 8 }, status: { color: '#8a65c8', backgroundColor: '#f2edfc', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, fontSize: 10, fontWeight: '700' }, leaveReason: { color: '#6f7b8c', fontSize: 12, marginTop: 8 }, profileCard: { backgroundColor: '#fff', borderRadius: 24, padding: 24, alignItems: 'center', gap: 8, marginBottom: 12 }, largeAvatar: { width: 72, height: 72, borderRadius: 24, backgroundColor: '#eee8fb', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }, largeAvatarText: { color: '#7040d8', fontSize: 24, fontWeight: '800' }, role: { backgroundColor: '#f1edfb', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, marginTop: 8 }, roleText: { color: '#7040d8', fontWeight: '700', fontSize: 11 }, nav: { backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#eef0f5', flexDirection: 'row', paddingTop: 8, paddingBottom: Platform.OS === 'android' ? 12 : 4 }, navItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 4 }, navText: { color: '#97a0b0', fontSize: 10, fontWeight: '600' }, navActive: { color: '#7040d8' },
});
