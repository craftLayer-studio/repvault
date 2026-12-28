"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { TextInput } from "@astryxdesign/core/TextInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { DEFAULT_SERVICE_CODE, formatPhone } from "@/domain";
import { post } from "@/lib/client";
import { useAction } from "./useAction";

export type GymValues = {
  name: string;
  city: string;
  address: string;
  upiVpa: string;
  whatsapp: string;
  /** Null until the owner has answered. */
  gstRegistered: boolean | null;
  gstin: string | null;
  receiptPrefix: string | null;
  deskDiscountBp: number;
  serviceCode: string;
};

/** The gym's own details. Every visitor shares the demo gym, so there only the GST answer and the receipt letters change. */
export function GymForm({ gym, isDemo }: { gym: GymValues; isDemo: boolean }) {
  const { notice, run } = useAction();
  const [v, setV] = useState({
    name: gym.name,
    city: gym.city,
    address: gym.address,
    upiVpa: gym.upiVpa,
    whatsapp: gym.whatsapp ? formatPhone(gym.whatsapp) : "",
    gst: gym.gstRegistered === null ? "" : gym.gstRegistered ? "yes" : "no",
    gstin: gym.gstin ?? "",
    receiptPrefix: gym.receiptPrefix ?? "",
    discount: gym.deskDiscountBp / 100,
    serviceCode: gym.serviceCode,
  });
  const locked = isDemo ? { isDisabled: true, disabledMessage: "Fixed in the demo, because every visitor shares this gym." } : {};
  return (
    <Card>
      <VStack gap={4}>
        <Heading level={2}>Your gym</Heading>
        <Grid columns={{ minWidth: 240, max: 2, repeat: "fit" }} gap={3}>
          <TextInput label="Gym name" value={v.name} onChange={(name) => setV({ ...v, name })} {...locked} />
          <TextInput label="City" value={v.city} onChange={(city) => setV({ ...v, city })} {...locked} />
          <TextInput label="Address" description="Printed on receipts." value={v.address} onChange={(address) => setV({ ...v, address })} {...locked} />
          <TextInput label="UPI ID" description="Members pay to this ID." placeholder="yourgym@okbank" value={v.upiVpa} onChange={(upiVpa) => setV({ ...v, upiVpa })} {...locked} />
          <TextInput label="WhatsApp number" type="tel" inputMode="tel" value={v.whatsapp} onChange={(whatsapp) => setV({ ...v, whatsapp })} {...locked} />
          <TextInput label="Receipt letters" description="Up to 4 letters in front of receipt numbers, for example IRON." value={v.receiptPrefix} onChange={(p) => setV({ ...v, receiptPrefix: p.toUpperCase().slice(0, 4) })} autoCapitalize="characters" />
          <NumberInput label="Discount the front desk may give" description="More than this needs you." units="%" value={v.discount} onChange={(discount) => setV({ ...v, discount })} min={0} max={100} />
        </Grid>
        <RadioList label="Is the gym registered for GST?" value={v.gst} onChange={(gst) => setV({ ...v, gst })}>
          <RadioListItem value="no" label="No" description="No GST on any sale. Members get a plain receipt." />
          <RadioListItem value="yes" label="Yes" description="GST is worked out from the final price. Members get a tax invoice." />
        </RadioList>
        {v.gst === "yes" && (
          <VStack gap={2}>
            <TextInput label="GSTIN" description="15 characters, from your GST certificate." value={v.gstin} onChange={(g) => setV({ ...v, gstin: g.toUpperCase().slice(0, 15) })} autoCapitalize="characters" isRequired />
            <TextInput label="Service code (SAC)" description="Printed on tax invoices. 999723 is for gyms; your accountant can confirm it." value={v.serviceCode} onChange={(c) => setV({ ...v, serviceCode: c.replace(/\D/g, "").slice(0, 8) })} inputMode="numeric" />
            <Text type="supporting" color="secondary">Show one invoice to your accountant before you use them for real.</Text>
          </VStack>
        )}
        {notice && <Banner status={notice.status} title={notice.text} />}
        <HStack>
          <Button
            label="Save gym details"
            variant="primary"
            isDisabled={v.gst === ""}
            clickAction={async () => {
              await run(() => post("/api/owner/gym", { name: v.name, city: v.city, address: v.address, upiVpa: v.upiVpa, whatsapp: v.whatsapp, gstRegistered: v.gst === "yes", gstin: v.gstin, receiptPrefix: v.receiptPrefix, deskDiscountBp: Math.round((v.discount || 0) * 100), serviceCode: v.serviceCode || DEFAULT_SERVICE_CODE }), "Gym details saved");
            }}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
