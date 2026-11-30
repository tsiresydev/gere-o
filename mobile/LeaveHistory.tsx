import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError, Leave, LeaveBalanceHistory } from './api';

type Props = { token: string; leaves: Leave[]; revision: number };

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

export function LeaveHistory({ token, leaves, revision }: Props) {
  const [history, setHistory] = useState<LeaveBalanceHistory | null>(null);
  const [month, setMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api<LeaveBalanceHistory>('/leaves/balance/history', token)
      .then((data) => {
        if (cancelled) return;
        setHistory(data);
        setMonth(data.currentMonth);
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

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Suivi mois par mois</Text>
      <Text style={styles.subtitle}>Solde, acquis et congés — report du mois précédent</Text>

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
  subtitle: { color: '#8792a4', fontSize: 12, marginTop: 4, marginBottom: 14 },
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
