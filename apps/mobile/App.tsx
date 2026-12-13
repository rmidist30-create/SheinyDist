import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { supabase } from "./src/lib/supabase";

export default function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<any>(null);
  const [role, setRole] = useState("customer");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session?.user?.id) return;
    supabase.from("profiles").select("role").eq("id", session.user.id).single().then(({ data }) => { if (data?.role) setRole(data.role); });
  }, [session]);
  const login = async () => { const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); if (error) Alert.alert("Connexion impossible", error.message); };
  const signup = async () => { const { error } = await supabase.auth.signUp({ email: email.trim(), password }); if (error) Alert.alert("Inscription impossible", error.message); else Alert.alert("Inscription", "Vérifiez votre e-mail si la confirmation est activée."); };
  if (loading) return <View style={s.center}><ActivityIndicator size="large" color="#16794b" /></View>;
  return <SafeAreaView style={s.page}><StatusBar style="dark" /><View style={s.card}>
    <Text style={s.brand}>SheinyDist</Text><Text style={s.sub}>Livraison simple. Suivi en toute confiance.</Text>
    {session ? <><Text style={s.heading}>Bienvenue</Text><Text style={s.info}>Espace : {role}</Text><Text style={s.info}>{session.user.email}</Text><Pressable style={s.button} onPress={() => supabase.auth.signOut()}><Text style={s.buttonText}>Se déconnecter</Text></Pressable></> : <>
      <Text style={s.heading}>Connexion</Text><TextInput style={s.input} placeholder="Adresse e-mail" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} /><TextInput style={s.input} placeholder="Mot de passe" secureTextEntry value={password} onChangeText={setPassword} /><Pressable style={s.button} onPress={login}><Text style={s.buttonText}>Se connecter</Text></Pressable><Pressable onPress={signup}><Text style={s.link}>Créer un compte client</Text></Pressable>
    </>}
  </View></SafeAreaView>;
}
const s = StyleSheet.create({page:{flex:1,backgroundColor:"#f3f7f4",justifyContent:"center",padding:22},center:{flex:1,justifyContent:"center",alignItems:"center"},card:{backgroundColor:"#fff",padding:24,borderRadius:18,gap:14},brand:{fontSize:30,fontWeight:"800",color:"#16794b",textAlign:"center"},sub:{color:"#647568",textAlign:"center"},heading:{fontSize:21,fontWeight:"700",color:"#17231d"},input:{borderWidth:1,borderColor:"#d7e2da",borderRadius:10,padding:13},button:{backgroundColor:"#16794b",padding:14,borderRadius:10,alignItems:"center"},buttonText:{color:"#fff",fontWeight:"700"},link:{textAlign:"center",color:"#16794b",padding:10},info:{color:"#475569"}});
