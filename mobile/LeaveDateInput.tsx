import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';

export function LeaveDateInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const candidate = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : new Date();
  const date = match && candidate.getFullYear() === Number(match[1]) && candidate.getMonth() === Number(match[2]) - 1 && candidate.getDate() === Number(match[3]) ? candidate : new Date();
  return <View style={s.field}><Text style={s.label}>{label}</Text><View style={s.row}><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} placeholder="AAAA-MM-JJ" placeholderTextColor="#9aa3b4" keyboardType="numbers-and-punctuation" style={s.input} /><Pressable accessibilityRole="button" accessibilityLabel={`Choisir : ${label}`} onPress={() => setOpen(true)} style={s.picker}><Ionicons name="calendar-outline" size={20} color="#7040d8" /></Pressable></View>{open && <><DateTimePicker value={date} mode="date" onChange={(event, selected) => { if (Platform.OS !== 'ios' || event.type === 'dismissed') setOpen(false); if (event.type === 'set' && selected) onChange(`${selected.getFullYear()}-${String(selected.getMonth() + 1).padStart(2, '0')}-${String(selected.getDate()).padStart(2, '0')}`); }} />{Platform.OS === 'ios' && <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={s.done}><Text style={s.link}>Terminé</Text></Pressable>}</>}</View>;
}
const s = StyleSheet.create({ field: { marginTop: 12, marginBottom: 4 }, label: { color: '#444d60', fontSize: 12, fontWeight: '700', marginBottom: 8 }, row: { flexDirection: 'row', gap: 8 }, input: { flex: 1, minHeight: 50, borderWidth: 1, borderColor: '#e8eaf1', backgroundColor: '#fafbfe', borderRadius: 12, paddingHorizontal: 14, fontSize: 14, color: '#252b3e' }, picker: { width: 50, minHeight: 50, borderRadius: 12, backgroundColor: '#f3efff', alignItems: 'center', justifyContent: 'center' }, done: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-end' }, link: { color: '#7040d8', fontWeight: '700' } });
