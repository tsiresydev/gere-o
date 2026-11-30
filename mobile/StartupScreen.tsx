import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';

export function StartupScreen() {
  const entrance = useRef(new Animated.Value(0)).current;
  const hand = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const intro = Animated.timing(entrance, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    const clock = Animated.loop(Animated.timing(hand, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }));
    intro.start(); clock.start();
    return () => { intro.stop(); clock.stop(); };
  }, [entrance, hand]);
  return <View style={s.screen} accessibilityRole="progressbar" accessibilityLabel="Ouverture de Gère-O"><StatusBar style="light" /><Animated.View style={[s.brand, { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}><View style={s.clock}><View style={s.center}><View style={s.hourHand} /><Animated.View style={[s.minuteHandContainer, { transform: [{ rotate: hand.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}><View style={s.minuteHand} /></Animated.View><View style={s.dot} /></View></View><Text style={s.name}>gère-o<Text style={s.point}>.</Text></Text><Text style={s.tagline}>VOTRE TEMPS, TOUT SIMPLEMENT</Text></Animated.View><Text style={s.loading}>Ouverture de votre espace…</Text></View>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: '#7040d8', justifyContent: 'center', alignItems: 'center' }, brand: { alignItems: 'center' }, clock: { width: 88, height: 88, borderRadius: 44, borderWidth: 5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff14' }, center: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }, hourHand: { position: 'absolute', width: 4, height: 20, backgroundColor: '#fff', borderRadius: 4, top: 16, transform: [{ rotate: '-45deg' }] }, minuteHandContainer: { position: 'absolute', width: 64, height: 64, alignItems: 'center' }, minuteHand: { width: 3, height: 27, backgroundColor: '#e2d5ff', borderRadius: 4, marginTop: 5 }, dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' }, name: { marginTop: 24, color: '#fff', fontSize: 40, fontWeight: '800', letterSpacing: -1 }, point: { color: '#d5c4ff' }, tagline: { color: '#e4d9fa', fontSize: 10, fontWeight: '700', letterSpacing: 1.5, marginTop: 8 }, loading: { position: 'absolute', bottom: '10%', color: '#e4d9fa', fontSize: 12 } });
