"use client";

// Scaffolded from the Astryx `login-card` template; frame kept, content replaced.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Center } from "@astryxdesign/core/Center";
import { VStack } from "@astryxdesign/core/Stack";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { Link } from "@astryxdesign/core/Link";
import { List, ListItem } from "@astryxdesign/core/List";
import { Wordmark } from "./Wordmark";
import { formatPhone } from "@/domain";
import { post } from "@/lib/client";

export function LoginForm({ demoStaff }: { demoStaff: { role: string; name: string; phone: string }[] }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function getCode(p = phone) {
    setError(null);
    try {
      const r = await post<{ demoOtp?: string }>("/api/auth/otp", { phone: p });
      setDemoOtp(r.demoOtp ?? null);
      // Demo: fill the code in, so trying the app is one more tap, not a copy-and-paste.
      setCode(r.demoOtp ?? "");
      setStep("code");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function verify() {
    setError(null);
    try {
      const r = await post<{ next: string }>("/api/auth/verify", { phone, code });
      router.push(r.next);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Center role="main" axis="both" padding={4}>
      <VStack gap={4} hAlign="center" width="100%" maxWidth={420}>
        <Wordmark size="xl" />
        <Card padding={6} width="100%">
          <VStack gap={4} hAlign="stretch">
            <VStack gap={1} hAlign="center">
              <Heading level={2} accessibilityLevel={1}>
                Staff sign in
              </Heading>
              <Text color="secondary" size="sm">
                Owner, front desk and trainers sign in with phone and a one-time code.
              </Text>
            </VStack>
            {error && <Banner status="error" title={error} />}
            {step === "phone" ? (
              <>
                <TextInput label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={setPhone} onEnter={() => void getCode()} size="lg" />
                <Button label="Get a code" variant="primary" size="lg" clickAction={() => getCode()} />
              </>
            ) : (
              <>
                {demoOtp ? (
                  <Banner status="info" title={`Demo code ${demoOtp}, filled in for you`} description="Shown on screen because this is the demo. No SMS is sent." />
                ) : (
                  <Banner status="info" title="Enter your code" description="SMS is not connected yet, so no code was sent. Only the demo gym's staff numbers show their code here." />
                )}
                <TextInput label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={setCode} onEnter={() => void verify()} size="lg" hasAutoFocus />
                <Button label="Sign in" variant="primary" size="lg" clickAction={verify} />
                <Button label="Use a different number" variant="ghost" onClick={() => { setStep("phone"); setCode(""); setDemoOtp(null); }} />
              </>
            )}
            {demoStaff.length > 0 && step === "phone" && (
              <>
                <Divider label="Demo staff: tap one" />
                <List hasDividers edge="flush">
                  {demoStaff.map((s) => (
                    <ListItem
                      key={s.phone}
                      label={`${s.role}: ${s.name}`}
                      description={<Text type="supporting" color="secondary" hasTabularNumbers>{formatPhone(s.phone)}</Text>}
                      endContent={
                        <Button
                          label="Use"
                          size="sm"
                          clickAction={async () => {
                            setPhone(s.phone);
                            await getCode(s.phone);
                          }}
                        />
                      }
                    />
                  ))}
                </List>
              </>
            )}
          </VStack>
        </Card>
        <Text type="supporting" color="secondary" justify="center">
          <Link href="/" type="supporting">RepVault home</Link> · <Link href="/demo" type="supporting">Try the demo without signing in</Link>
        </Text>
      </VStack>
    </Center>
  );
}
