"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { Section } from "@astryxdesign/core/Section";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { formatDateIST, formatINR, formatPhone, PAYMENT_MODE_LABEL, type DocumentKind, type DocumentSnapshot } from "@/domain";

export type Paper = DocumentSnapshot & {
  title: string;
  kind: DocumentKind;
  number: string;
  issuedAt: number;
  isCancelled: boolean;
  customerName: string;
  isDemo: boolean;
  totalPaise: number;
  /** Null on receipts: only a tax invoice or credit note shows tax. */
  tax: { taxablePaise: number; cgstPaise: number; sgstPaise: number; serviceCode: string | null } | null;
};

const TOTAL_LABEL: Record<DocumentKind, string> = { receipt: "Amount received", tax_invoice: "Total", credit_note: "Amount given back" };

function Line({ label, detail, amount, isStrong }: { label: string; detail?: string; amount: number; isStrong?: boolean }) {
  return (
    <HStack hAlign="between" vAlign="start" gap={3}>
      <VStack gap={0}>
        <Text weight={isStrong ? "semibold" : "normal"}>{label}</Text>
        {detail && <Text type="supporting" color="secondary">{detail}</Text>}
      </VStack>
      <Text weight={isStrong ? "semibold" : "normal"} hasTabularNumbers>{amount < 0 ? `- ${formatINR(-amount)}` : formatINR(amount)}</Text>
    </HStack>
  );
}

/** One receipt, tax invoice or credit note. Anyone with the link can open and print it. */
export function PaperPage({ paper }: { paper: Paper }) {
  const { gym, tax } = paper;
  // Central and state tax are half the rate each. A paper over plans with different rates names none.
  const halfRate = paper.gstBp > 0 ? ` ${paper.gstBp / 200}%` : "";
  return (
    <Center role="main" axis="horizontal">
      <Section width="100%" maxWidth={560} padding={4} variant="transparent">
        <VStack gap={4}>
          {paper.isCancelled && <Banner status="error" title="Cancelled" description={`This ${paper.title.toLowerCase()} was cancelled by the gym. It is not proof of payment.`} />}
          <Card>
            <VStack gap={4}>
              <VStack gap={1}>
                <HStack hAlign="between" vAlign="start" gap={3}>
                  <Heading level={1}>{gym.name}</Heading>
                  {paper.isDemo && <Badge label="Demo" variant="warning" />}
                </HStack>
                {(gym.address || gym.city) && <Text color="secondary">{[gym.address, gym.city].filter(Boolean).join(", ")}</Text>}
                {gym.whatsapp && <Text color="secondary">{formatPhone(gym.whatsapp)}</Text>}
                {gym.gstin && <Text color="secondary">GSTIN {gym.gstin}</Text>}
              </VStack>
              <Divider />
              <VStack gap={1}>
                <Heading level={2}>{paper.title}</Heading>
                <Text hasTabularNumbers>{`No. ${paper.number}`}</Text>
                <Text>{formatDateIST(paper.issuedAt)}</Text>
                <Text>{paper.kind === "receipt" ? `Received from ${paper.customerName}` : `For ${paper.customerName}`}</Text>
              </VStack>
              <Divider />
              <VStack gap={3}>
                {paper.lines.map((l, i) => <Line key={i} label={l.label} detail={l.detail} amount={l.amountPaise} />)}
              </VStack>
              <Divider />
              {tax && (
                <VStack gap={2}>
                  <Line label="Taxable value" detail={tax.serviceCode ? `Service code (SAC) ${tax.serviceCode}` : undefined} amount={tax.taxablePaise} />
                  <Line label={`Central tax (CGST)${halfRate}`} amount={tax.cgstPaise} />
                  <Line label={`State tax (SGST)${halfRate}`} amount={tax.sgstPaise} />
                </VStack>
              )}
              <Line label={TOTAL_LABEL[paper.kind]} detail={paper.mode && `By ${PAYMENT_MODE_LABEL[paper.mode]}`} amount={paper.totalPaise} isStrong />
              {paper.balancePaise !== undefined && <Text color="secondary">{paper.balancePaise > 0 ? `Still to pay after this: ${formatINR(paper.balancePaise)}` : "Nothing left to pay after this."}</Text>}
              {!!paper.against?.length && <Text type="supporting" color="secondary">{`Against tax invoice ${paper.against.join(", ")}`}</Text>}
              {paper.isDemo && <Text type="supporting" color="secondary">Made in a demo. No real money was paid.</Text>}
            </VStack>
          </Card>
          <HStack hAlign="center">
            <Button label="Print or save as PDF" variant="primary" onClick={() => window.print()} />
          </HStack>
        </VStack>
      </Section>
    </Center>
  );
}
