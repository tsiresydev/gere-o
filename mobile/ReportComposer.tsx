import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Alert } from './AppAlert';
import { api } from './api';

type Preview = { from: string; to: string; cc?: string; subject: string; message: string; monthLabel: string; workedDays: number; totalLeaveDays: number };
type Result = { success: boolean; error?: string };
type Props = { token: string; year: number; month: number; onSent: () => void };

export function ReportComposer({ token, year, month, onSent }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [to, setTo] = useState(''); const [cc, setCc] = useState(''); const [subject, setSubject] = useState(''); const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false); const [error, setError] = useState(''); const [reviewing, setReviewing] = useState(false);
  const sending = useRef(false);

  async function generate() {
    setLoading(true); setError('');
    try {
      const result = await api<Preview>('/email/report/preview', token, { method: 'POST', body: JSON.stringify({ year, month }) });
      setPreview(result); setTo(result.to ?? ''); setCc(result.cc ?? ''); setSubject(result.subject ?? ''); setBody(result.message ?? ''); setReviewing(false);
    } catch (err) { setError(err instanceof Error ? err.message : 'Impossible de préparer le rapport.'); }
    finally { setLoading(false); }
  }
  function review() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()) || !subject.trim() || !body.trim()) { setError('Vérifiez le destinataire, l’objet et le message.'); return; }
    setError(''); setReviewing(true);
  }
  async function send() {
    if (sending.current) return;
    sending.current = true; setLoading(true); setError('');
    try {
      const result = await api<Result>('/email/report/send', token, { method: 'POST', body: JSON.stringify({ year, month, to: to.trim(), ...(cc.trim() ? { cc: cc.trim() } : {}), subject: subject.trim(), message: body }) });
      if (!result.success) throw new Error(result.error || 'Le serveur n’a pas confirmé l’envoi.');
      setPreview(null); setReviewing(false); onSent(); Alert.alert('Rapport envoyé', `Votre rapport a été envoyé à ${to.trim()}.`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Envoi impossible.'); }
    finally { sending.current = false; setLoading(false); }
  }
  function confirm() {
    Alert.alert('Confirmer l’envoi', `Envoyer le rapport de ${preview?.monthLabel} à ${to.trim()}${cc.trim() ? `, avec copie à ${cc.trim()}` : ''} ?`, [{ text: 'Annuler', style: 'cancel' }, { text: 'Envoyer', onPress: () => void send() }]);
  }
  return <View style={s.card}><Text style={s.title}>Récapitulatif par e-mail</Text><Text style={s.hint}>Préparez le rapport du mois sélectionné, vérifiez son contenu puis confirmez l’envoi.</Text>
    {!preview && <Pressable style={s.button} disabled={loading} onPress={() => void generate()} accessibilityRole="button"><Text style={s.buttonText}>{loading ? 'Préparation…' : 'Préparer le rapport'}</Text></Pressable>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {preview && <><View style={s.stats}><Text style={s.statsText}>{preview.monthLabel}</Text><Text style={s.hint}>{preview.workedDays} jour(s) travaillé(s) · {preview.totalLeaveDays} j de congé</Text></View>{reviewing ? <><Text style={s.label}>Expéditeur</Text><Text style={s.value}>{preview.from}</Text><Text style={s.label}>Destinataire</Text><Text style={s.value}>{to}</Text>{!!cc.trim() && <><Text style={s.label}>Copie</Text><Text style={s.value}>{cc}</Text></>}<Text style={s.label}>Objet</Text><Text style={s.value}>{subject}</Text><Text style={s.label}>Message</Text><Text style={s.message}>{body}</Text><Pressable style={s.button} disabled={loading} onPress={confirm} accessibilityRole="button"><Text style={s.buttonText}>{loading ? 'Envoi…' : 'Confirmer et envoyer'}</Text></Pressable><Pressable style={s.secondary} disabled={loading} onPress={() => setReviewing(false)} accessibilityRole="button"><Text style={s.secondaryText}>Modifier le rapport</Text></Pressable></> : <><Text style={s.label}>Expéditeur</Text><Text style={s.value}>{preview.from}</Text><Input label="Destinataire" value={to} change={setTo} email /><Input label="Copie (facultatif)" value={cc} change={setCc} email /><Input label="Objet" value={subject} change={setSubject} /><Input label="Message" value={body} change={setBody} multiline /><Pressable style={s.button} onPress={review} accessibilityRole="button"><Text style={s.buttonText}>Vérifier avant l’envoi</Text></Pressable><Pressable style={s.secondary} onPress={() => setPreview(null)} accessibilityRole="button"><Text style={s.secondaryText}>Annuler</Text></Pressable></>}</>}{loading && preview && <ActivityIndicator style={{ marginTop: 8 }} color="#7040d8" />}</View>;
}

function Input({ label, value, change, email, multiline }: { label: string; value: string; change: (s: string) => void; email?: boolean; multiline?: boolean }) { return <><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} style={[s.input, multiline && s.multiline]} value={value} onChangeText={change} autoCapitalize={email ? 'none' : 'sentences'} keyboardType={email ? 'email-address' : 'default'} multiline={multiline} textAlignVertical={multiline ? 'top' : 'center'} /></>; }

const s = StyleSheet.create({ card: { backgroundColor: '#fff', borderRadius: 20, padding: 20, marginTop: 16, marginBottom: 8 }, title: { color: '#292f42', fontSize: 16, fontWeight: '700' }, hint: { color: '#8490a2', fontSize: 12, lineHeight: 19, marginTop: 8 }, stats: { backgroundColor: '#f5f1ff', padding: 12, borderRadius: 12, marginTop: 16 }, statsText: { color: '#7040d8', fontSize: 14, fontWeight: '700' }, label: { fontSize: 12, color: '#444d60', fontWeight: '700', marginTop: 16, marginBottom: 8 }, value: { fontSize: 14, color: '#444d60' }, input: { borderWidth: 1, borderColor: '#e8eaf1', backgroundColor: '#fafbfe', borderRadius: 12, paddingHorizontal: 12, minHeight: 48, fontSize: 14, color: '#252b3e' }, multiline: { minHeight: 150, paddingVertical: 12 }, message: { fontSize: 14, lineHeight: 22, color: '#444d60', padding: 12, backgroundColor: '#fafbfe', borderRadius: 12 }, button: { minHeight: 48, borderRadius: 12, marginTop: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#7545d8' }, buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' }, secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, secondaryText: { color: '#7040d8', fontSize: 13, fontWeight: '700' }, error: { color: '#a34040', backgroundColor: '#fff0ef', padding: 12, marginTop: 12, borderRadius: 12, fontSize: 13 } });
