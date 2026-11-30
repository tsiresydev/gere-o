import React, { useEffect, useRef, useState } from 'react';
import { Alert as NativeAlert, AlertButton, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, Provider as PaperProvider } from 'react-native-paper';

type Notice = { title: string; message?: string; buttons: AlertButton[] };
let showNotice: ((notice: Notice) => void) | null = null;

// Preserve the existing confirmation callbacks while displaying them consistently.
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    const notice = { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] };
    if (showNotice) showNotice(notice);
    else NativeAlert.alert(title, message, buttons);
  },
};

export function AlertProvider({ children }: { children: React.ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const current = useRef<Notice | null>(null);
  const queue = useRef<Notice[]>([]);
  useEffect(() => {
    const show = (next: Notice) => {
      if (current.current) { queue.current.push(next); return; }
      current.current = next;
      setNotice(next);
    };
    showNotice = show;
    return () => { if (showNotice === show) showNotice = null; };
  }, []);
  function choose(button?: AlertButton) {
    if (!current.current) return;
    current.current = null;
    setNotice(null);
    button?.onPress?.();
    if (!current.current && queue.current.length) {
      current.current = queue.current.shift() ?? null;
      setNotice(current.current);
    }
  }
  const cancel = notice?.buttons.find(button => button.style === 'cancel');
  return <PaperProvider><>{children}<Portal><Dialog visible={!!notice} dismissable={false} dismissableBackButton={!!cancel} onDismiss={() => choose(cancel)} style={s.dialog}><Dialog.Title style={s.title}>{notice?.title}</Dialog.Title><Dialog.Content style={s.content}><ScrollView><Text style={s.message}>{notice?.message}</Text></ScrollView></Dialog.Content><View style={s.actions}>{notice?.buttons.map((button, index) => <Button key={index} mode={button.style === 'cancel' ? 'outlined' : 'contained'} buttonColor={button.style === 'destructive' ? '#b0444b' : button.style === 'cancel' ? undefined : '#7040d8'} textColor={button.style === 'cancel' ? '#7040d8' : '#fff'} onPress={() => choose(button)} style={s.button} contentStyle={s.buttonContent} labelStyle={s.buttonLabel}>{button.text || 'OK'}</Button>)}</View></Dialog></Portal></></PaperProvider>;
}
const s = StyleSheet.create({ dialog: { backgroundColor: '#fff', borderRadius: 24 }, title: { color: '#242a3d', fontSize: 20, fontWeight: '700' }, content: { maxHeight: 300 }, message: { color: '#596477', fontSize: 15, lineHeight: 23 }, actions: { paddingHorizontal: 24, paddingBottom: 24, paddingTop: 8, gap: 8 }, button: { borderRadius: 12 }, buttonContent: { minHeight: 48 }, buttonLabel: { fontSize: 14, fontWeight: '700' } });
