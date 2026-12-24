// Sign in, create an account, or ask for a reset link: one paper form, three jobs, then "check your email", or the code that proves it's yours.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, View, type TextInputInstance } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { FADE, Anim, Btn, Dashes, Disc, Err, Glow, HOLE, Icon, initials, Input, Receipt, T, Tap, tintOf } from "@/components/ui";
import { confirmEmail, forgotPassword, sendCode, signIn, signUp } from "@/lib/auth";
import { ON, TINT, useTheme } from "@/lib/theme";

type Mode = "signin" | "signup" | "forgot" | "sent" | "code";
const WORDS: Record<Mode, [title: string, sub: string, button: string]> = {
  signin: ["Sign in", "Your tabs, trips and friends, on any device.", "Sign in"],
  signup: ["Create your account", "You can add your UPI ID later.", "Create account"],
  forgot: ["Reset your password", "We'll email you a link to set a new one.", "Send reset link"],
  sent: ["Check your email", "Look in spam too.", "Back to sign in"],
  code: ["Confirm your email", "So nobody else can use your address.", "Confirm"],
};
const MIN = 8;

export default function Login() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === "signup" ? "signup" : "signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [tried, setTried] = useState(false); // nothing is marked wrong until you've pressed the button once
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<TextInputInstance>(null), pwRef = useRef<TextInputInstance>(null);
  const [title, sub, button] = WORDS[mode];
  const signup = mode === "signup";

  const mail = email.trim(), [user, host = ""] = mail.split("@");
  const fix = /^(gmial|gamil|gmal|gmai|gnail)\.com$|^gmail\.(con|co|cm)$/i.test(host) ? `${user}@gmail.com` : "";
  const left = MIN - password.length;
  const wrong = {
    name: signup && !name.trim() ? "Enter your name." : "",
    email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ? "" : "Enter your email address.",
    password: mode !== "forgot" && !password ? "Enter your password." : "",
    short: signup && !!password && left > 0, // the meter says how many are missing
  };
  const go = (next: Mode) => { setMode(next); setTried(false); setError(""); };
  const back = () => (mode === "forgot" || mode === "sent" || mode === "code" ? go("signin") : router.canGoBack() ? router.back() : router.replace("/welcome"));

  const submit = async () => {
    if (mode === "sent") return go("signin");
    if (busy) return;
    setError("");
    setTried(true);
    if (mode === "code" && code.length !== 6) return;
    if (wrong.name || wrong.email || wrong.password || wrong.short) return;
    setBusy(true);
    try {
      // Signed in, the app itself moves on to Home (app/_layout).
      if (mode === "code") await confirmEmail(mail, code, password);
      else if (mode === "signin" || signup) {
        if (!(await (signup ? signUp(name.trim(), mail, password) : signIn(mail, password)))) { setCode(""); setResent(false); go("code"); }
      }
      else {
        await forgotPassword(mail);
        go("sent");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tick = <View className="h-6 w-6 items-center justify-center rounded-full bg-owed"><Icon.Check color={ON} size={14} /></View>;

  return (
    <SafeAreaView className="flex-1 bg-ground">
      <Glow color={TINT.mint} size={560} style={{ top: -250, right: -210 }} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerClassName="px-5 pb-3 pt-3.5" contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <Tap accessibilityRole="button" accessibilityLabel="Back" onPress={back} className="h-11 w-11 items-center justify-center rounded-full" style={HOLE}>
            <Icon.Back color={colors.text} size={21} />
          </Tap>
          <Anim key={mode} entering={FADE}>
            <T accessibilityRole="header" className="px-1 pt-4 text-[32px] font-bold leading-9" style={{ letterSpacing: -0.6 }}>{title}</T>
            <T className="px-1 pb-4 pt-1.5 text-base text-muted">{sub}</T>
            <Receipt pad="px-4 pb-4 pt-5">
              {mode === "sent" ? (
                <View className="items-center pb-5">
                  <Disc icon={Icon.Mail} tint={TINT.mint} size={64} />
                  <T className="pt-3.5 text-center text-[17px] font-semibold">{mail}</T>
                  <T className="pt-1.5 text-center text-[15px] leading-5 text-muted">If this email has an account, a reset link is on its way. It works for 15 minutes.</T>
                </View>
              ) : mode === "code" ? (
                <View className="pb-1">
                  <T className="pb-3 text-[15px] leading-5 text-muted">We sent a 6-digit code to <T className="text-[15px] font-semibold">{mail}</T>. It works for 5 minutes. Look in spam too.</T>
                  <Input label="Code" icon={Icon.Mail} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ""))} placeholder="123456" maxLength={6} keyboardType="number-pad"
                    autoComplete="one-time-code" textContentType="oneTimeCode" autoFocus onSubmitEditing={submit} error={tried && code.length !== 6 ? "The code is 6 digits." : ""} />
                  <Tap accessibilityRole="button" onPress={() => sendCode(mail).then(() => { setResent(true); setError(""); }, (err) => setError((err as Error).message))} className="h-11 justify-center self-end px-0.5">
                    <T accessibilityLiveRegion="polite" className="text-[15px] font-semibold text-accent">{resent ? "Sent again" : "Send a new code"}</T>
                  </Tap>
                </View>
              ) : (
                <>
                  {signup && (
                    <>
                      {/* your badge, as it will look in every tab */}
                      <View className="flex-row items-center gap-3.5 pb-4">
                        <View className="h-[54px] w-[54px] items-center justify-center rounded-full" style={{ backgroundColor: name.trim() ? tintOf(name) : TINT.grey }}>
                          {name.trim() ? <T className="text-lg font-semibold text-ink-text">{initials(name)}</T> : <Icon.User color={ON} size={24} />}
                        </View>
                        <View className="flex-1">
                          <T className="text-lg font-semibold" numberOfLines={1}>{name.trim() || "Your name"}</T>
                          <T className="text-sm text-muted">How friends will see you</T>
                        </View>
                      </View>
                      <Dashes width={2} />
                    </>
                  )}
                  <View className={`gap-3 ${signup ? "pt-4" : ""}`}>
                    {signup && (
                      <Input label="Your name" icon={Icon.User} value={name} onChangeText={setName} placeholder="As your friends know you" maxLength={40}
                        autoCapitalize="words" autoComplete="name" textContentType="name" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => emailRef.current?.focus()}
                        error={tried ? wrong.name : ""} right={name.trim() ? tick : null} />
                    )}
                    <View>
                      <Input ref={emailRef} label="Email" icon={Icon.Mail} value={email} onChangeText={setEmail} placeholder="you@example.com" maxLength={254}
                        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress"
                        returnKeyType={mode === "forgot" ? "send" : "next"} submitBehavior="submit" onSubmitEditing={() => (mode === "forgot" ? submit() : pwRef.current?.focus())}
                        error={tried ? wrong.email : ""} right={!wrong.email && !fix ? tick : null} />
                      {!!fix && (
                        <Tap accessibilityRole="button" onPress={() => setEmail(fix)} className="min-h-11 justify-center px-0.5">
                          <T className="text-[15px] text-muted">Did you mean <T className="text-[15px] font-semibold text-accent">{fix}</T>?</T>
                        </Tap>
                      )}
                    </View>
                    {mode !== "forgot" && (
                      <View>
                        <Input ref={pwRef} label="Password" icon={Icon.Lock} value={password} onChangeText={setPassword} secureTextEntry={!showPw} maxLength={128}
                          autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={submit}
                          placeholder={signup ? `At least ${MIN} characters` : "Your password"} autoComplete={signup ? "new-password" : "current-password"}
                          textContentType={signup ? "newPassword" : "password"}
                          error={tried ? wrong.password : ""} bad={tried && (!!wrong.password || wrong.short)}
                          right={
                            <Tap accessibilityRole="button" accessibilityLabel={showPw ? "Hide password" : "Show password"} onPress={() => setShowPw(!showPw)} className="h-12 w-12 items-center justify-center">
                              {showPw ? <Icon.EyeOff color={colors.accent} size={22} /> : <Icon.Eye color={colors.accent} size={22} />}
                            </Tap>
                          } />
                        {signup ? (
                          <>
                            <View className="flex-row gap-1 px-0.5 pt-2.5">
                              {Array.from({ length: MIN }, (_, i) => (
                                <View key={i} className="h-[5px] flex-1 rounded-full" style={{ backgroundColor: i >= password.length ? colors.line : left > 0 ? "#e09a3a" : colors.owed }} />
                              ))}
                            </View>
                            <T accessibilityLiveRegion="polite" className={`px-0.5 pt-1.5 text-sm ${left <= 0 ? "text-owed" : tried && wrong.short ? "text-owe" : "text-muted"}`}>
                              {left === MIN ? `At least ${MIN} characters` : left > 0 ? `${left} more character${left === 1 ? "" : "s"} to go` : "Long enough"}
                            </T>
                          </>
                        ) : (
                          <Tap accessibilityRole="button" onPress={() => go("forgot")} className="h-11 justify-center self-end px-0.5">
                            <T className="text-[15px] font-semibold text-accent">Forgot password?</T>
                          </Tap>
                        )}
                      </View>
                    )}
                  </View>
                </>
              )}
              <Dashes width={2} className={mode === "signin" ? "mb-4 mt-1" : "my-4"} />
              {!!error && <View className="pb-3"><Err>{error}</Err></View>}
              <Btn variant="ink" title={button} busy={busy} onPress={submit} />
            </Receipt>
          </Anim>
          {mode !== "code" && <View className="mt-auto flex-row items-center justify-center pt-3">
            <T className="text-base text-muted">{signup ? "Have an account?" : "New here?"}</T>
            <Tap accessibilityRole="link" onPress={() => go(signup ? "signin" : "signup")} className="h-12 justify-center px-2">
              <T className="text-base font-semibold text-accent">{signup ? "Sign in" : "Create an account"}</T>
            </Tap>
          </View>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
