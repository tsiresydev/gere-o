import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from './AppAlert';
import { api, ApiError, Leave, LeaveBalanceHistory } from './api';

type Props = { token: string; leaves: Leave[]; revision: number; onChanged: () => void };

const days = (value: number): string =>
  `${(Math.round(value * 100) / 100).toLocaleString('fr-FR')} j`;

const monthLabel = (month: string): string => {
  const label = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${month}-01T00:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
};

const dateFr = (date: string): string => {
  const value = new Date(`${date.slice(0, 10)}T12:00:00`);
  return Number.isNaN(value.getTime())
    ? date
    : value.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

const typeLabel = (type: string): string =>
  ({ PAID: 'Payé', UNPAID: 'Non payé', HOLIDAY: 'Férié' } as Record<string, string>)[type] ?? type;

export function LeaveHistory({ token, leaves, revision, onChanged }: Props) {
  const [history, setHistory] = useState<LeaveBalanceHistory | null>(null);
  const [month, setMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState('');
  const [saving, setSaving] = useState(false);
  const operation = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api<LeaveBalanceHistory>('/leaves/balance/history', token)
      .then((data) => {
        if (cancelled) return;
        setHistory(data);
        setMonth(data.currentMonth);
        setInitial(String(data.initialBalance));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError && err.status === 401
            ? 'Votre session a expiré. Reconnectez-vous pour voir le suivi.'
            : 'Impossible de charger le suivi des congés.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, revision]);

  const index = history?.months.findIndex((item) => item.month === month) ?? -1;
  const selected = history && index >= 0 ? history.months[index] : null;
  const monthLeaves = selected
    ? leaves.filter(
        (item) =>
          item.startDate.slice(0, 7) <= selected.month &&
          item.endDate.slice(0, 7) >= selected.month &&
          item.status !== 'CANCELLED' &&
          item.status !== 'REJECTED',
      )
    : [];

  function openEditor() {
    setError('');
    setInitial(String(history?.initialBalance ?? 0));
    setEditing(true);
  }

  function confirmInitial() {
    const value = initial.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(value) || !Number.isFinite(Number(value))) {
      setError('Indiquez un nombre positif ou nul, avec deux décimales maximum.');
      return;
    }
    Alert.alert(
      'Modifier le solde initial ?',
      `Le solde initial passera de ${days(history?.initialBalance ?? 0)} à ${days(Number(value))}. L’historique sera recalculé.`,
      [
        { text: 'Retour', style: 'cancel' },
        { text: 'Confirmer', onPress: () => void saveInitial(Number(value)) },
      ],
    );
  }

  async function saveInitial(value: number) {
    if (operation.current) return;
    operation.current = true;
    setSaving(true);
    setError('');
    try {
      await api('/leaves/balance/init', token, {
        method: 'POST',
        body: JSON.stringify({ initialDays: value }),
      });
      setEditing(false);
      onChanged();
      Alert.alert('Solde mis à jour', 'Le solde initial a été enregistré et le suivi recalculé.');
    } catch (err: unknown) {
      if (!(err instanceof ApiError) || err.status >= 500) {
        setEditing(false);
        onChanged();
        Alert.alert('Résultat non confirmé', 'Vérifiez le solde affiché avant de réessayer.');
      } else {
        setError(err.message);
      }
    } finally {
      operation.current = false;
      setSaving(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Suivi mois par mois</Text>
      <Text style={styles.subtitle}>Basé sur votre solde — 2,08 j acquis par mois et report du mois précédent.</Text>

      {history && (
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={openEditor}
          style={[styles.actionButton, saving && { opacity: 0.6 }]}
        >
          <Ionicons name="settings-outline" size={16} color="#7040d8" />
          <Text style={styles.actionText}>
            {saving ? 'Initialisation…' : 'Initialiser / Modifier'}
          </Text>
        </Pressable>
      )}

      {editing && (
        <View style={styles.editor}>
          <Text style={styles.editorLabel}>Solde initial en jours</Text>
          <TextInput
            accessibilityLabel="Solde initial en jours"
            value={initial}
            onChangeText={setInitial}
            keyboardType="decimal-pad"
            style={styles.input}
            editable={!saving}
          />
          <Text style={styles.editorHint}>Le solde actuel sera recalculé à partir de cette valeur.</Text>
          <View style={styles.editorActions}>
            <Pressable accessibilityRole="button" onPress={() => setEditing(false)} style={styles.editorButtonSecondary}>
              <Text style={styles.editorTextSecondary}>Annuler</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={saving} onPress={confirmInitial} style={[styles.editorButton, saving && { opacity: 0.6 }]}>
              <Text style={styles.editorText}>Vérifier la modification</Text>
            </Pressable>
          </View>
        </View>
      )}

      {loading && !history && <ActivityIndicator color="#7040d8" style={styles.loader} />}
      {!!error && <Text style={styles.error}>{error}</Text>}

      {selected && history && (
        <>
          <View style={styles.nav}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mois précédent"
              accessibilityState={{ disabled: index <= 0 }}
              disabled={index <= 0}
              onPress={() => setMonth(history.months[index - 1].month)}
              style={[styles.navButton, index <= 0 && styles.navButtonDisabled]}
            >
              <Ionicons name="chevron-back" size={20} color={index <= 0 ? '#c3c9d4' : '#7040d8'} />
            </Pressable>
            <Text accessibilityRole="header" style={styles.month}>
              {monthLabel(selected.month)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mois suivant"
              accessibilityState={{ disabled: index >= history.months.length - 1 }}
              disabled={index >= history.months.length - 1}
              onPress={() => setMonth(history.months[index + 1].month)}
              style={[styles.navButton, index >= history.months.length - 1 && styles.navButtonDisabled]}
            >
              <Ionicons
                name="chevron-forward"
                size={20}
                color={index >= history.months.length - 1 ? '#c3c9d4' : '#7040d8'}
              />
            </Pressable>
          </View>

          <View style={styles.stats}>
            <View style={[styles.stat, styles.statPrimary]}>
              <Text style={styles.statLabel}>Solde fin de mois</Text>
              <Text style={[styles.statValue, styles.statValuePrimary]}>
                {days(selected.closingBalance)}
              </Text>
              <Text style={styles.statFormula}>
                {days(selected.openingBalance)} + {days(selected.accruedDays)} − {days(selected.takenDays)}
              </Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>Acquis ce mois</Text>
              <Text style={styles.statValue}>{days(selected.accruedDays)}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statLabel}>Pris ce mois</Text>
              <Text style={styles.statValue}>{days(selected.takenDays)}</Text>
            </View>
          </View>

          <View style={styles.details}>
            <View style={styles.detail}>
              <Text style={styles.detailLabel}>Report du mois précédent</Text>
              <Text style={styles.detailValue}>{days(selected.openingBalance)}</Text>
            </View>
            <View style={styles.detail}>
              <Text style={styles.detailLabel}>Congés période</Text>
              <Text style={styles.detailValue}>{days(selected.leaveDays)}</Text>
            </View>
            <View style={styles.detail}>
              <Text style={styles.detailLabel}>Jours fériés</Text>
              <Text style={styles.detailValue}>{days(selected.holidayDays)}</Text>
            </View>
            <View style={styles.detail}>
              <Text style={styles.detailLabel}>Demandes</Text>
              <Text style={styles.detailValue}>{selected.requestCount}</Text>
            </View>
          </View>

          <Text style={styles.listTitle}>Congés de ce mois</Text>
          {monthLeaves.length === 0 ? (
            <Text style={styles.empty}>Aucun congé sur cette période.</Text>
          ) : (
            monthLeaves.map((item) => (
              <View key={item.id} style={styles.leaveRow}>
                <View style={styles.leaveRowTop}>
                  <Text style={styles.leaveDates}>
                    {dateFr(item.startDate)} → {dateFr(item.endDate)}
                  </Text>
                  <Text style={styles.leaveDays}>{days(item.durationDays)}</Text>
                </View>
                <Text style={styles.leaveReason} numberOfLines={2}>
                  {item.reason}
                </Text>
                <Text style={styles.leaveType}>{typeLabel(item.leaveType)}</Text>
              </View>
            ))
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
  },
  title: { color: '#242a3d', fontSize: 17, fontWeight: '700' },
  subtitle: { color: '#8792a4', fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 12 },
  actionButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#eee9fa',
    borderRadius: 12,
    marginBottom: 14,
  },
  actionText: { color: '#7040d8', fontSize: 13, fontWeight: '700' },
  editor: {
    backgroundColor: '#f7f8fc',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  editorLabel: { color: '#444d60', fontSize: 12, fontWeight: '700', marginBottom: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#e8eaf1',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#252b3e',
    backgroundColor: '#fff',
  },
  editorHint: { color: '#8993a4', fontSize: 11, lineHeight: 16, marginTop: 8 },
  editorActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  editorButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: '#7545d8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorButtonSecondary: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#eee9fa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  editorTextSecondary: { color: '#7040d8', fontSize: 12, fontWeight: '700' },
  loader: { marginVertical: 16 },
  error: { color: '#a34040', fontSize: 13, lineHeight: 19, marginVertical: 12 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    backgroundColor: '#f7f8fc',
    borderRadius: 14,
    marginBottom: 14,
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#eee9fa',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navButtonDisabled: { backgroundColor: '#f1f2f6' },
  month: { flex: 1, textAlign: 'center', color: '#252b3e', fontSize: 14, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: {
    flex: 1,
    minHeight: 86,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 14,
    backgroundColor: '#f7f8fc',
    borderWidth: 1,
    borderColor: '#eef0f5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statPrimary: { backgroundColor: '#eee9fa', borderColor: '#d9cbf8' },
  statLabel: { color: '#8792a4', fontSize: 10, fontWeight: '600', textAlign: 'center' },
  statValue: { color: '#252b3e', fontSize: 18, fontWeight: '800', marginTop: 8 },
  statValuePrimary: { color: '#7040d8' },
  statFormula: { color: '#8792a4', fontSize: 9, lineHeight: 13, textAlign: 'center', marginTop: 4 },
  details: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  detail: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#eef0f5',
  },
  detailLabel: { color: '#8792a4', fontSize: 10, lineHeight: 14, flexShrink: 1 },
  detailValue: { color: '#252b3e', fontSize: 12, fontWeight: '700', flexShrink: 0 },
  listTitle: { color: '#242a3d', fontSize: 14, fontWeight: '700', marginTop: 18, marginBottom: 10 },
  empty: { color: '#8792a4', fontSize: 13, backgroundColor: '#f7f8fc', borderRadius: 12, padding: 14 },
  leaveRow: {
    backgroundColor: '#f7f8fc',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  leaveRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  leaveDates: { color: '#252b3e', fontSize: 12, fontWeight: '700' },
  leaveDays: { color: '#7040d8', fontSize: 13, fontWeight: '800' },
  leaveReason: { color: '#6f7b8c', fontSize: 12, marginTop: 6 },
  leaveType: {
    alignSelf: 'flex-start',
    color: '#7040d8',
    backgroundColor: '#eee9fa',
    fontSize: 10,
    fontWeight: '700',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 8,
  },
});
