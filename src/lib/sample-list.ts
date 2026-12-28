import { DAY_MS, istDateKey } from "@/domain";

/** A made-up member list for trying the import in the demo. Dates follow today, and three rows need the owner's help. */
export function sampleMemberList(nowMs: number): string {
  const day = (offset: number) => istDateKey(nowMs + offset * DAY_MS).split("-").reverse().join("/");
  const rows = [
    ["Member ID", "Name", "Mobile Number", "Gender", "Plan", "Expiry Date", "Plan Fee (INR)", "Paid Amount (INR)", "Batch"],
    ["KF-201", "Tanvi Deshpande", "98110 00101", "F", "Monthly", day(21), "1,600", "1,600", "6 am"],
    ["KF-202", "Sameer Qureshi", "+91 98110 00102", "M", "Quarterly", day(64), "4,400", "3,000", "7 pm"],
    ["KF-203", "Leela Pillai", "09811000103", "F", "Annual", day(210), "14,000", "14,000", "6 am"],
    ["KF-204", "Nikhil Pillai", "09811000103", "M", "Annual", day(210), "14,000", "14,000", "6 am"],
    ["KF-205", "Harsh Vora", "9811000105", "M", "Student Offer", day(12), "1,200", "1,200", "7 pm"],
    ["KF-206", "Ishita Bose", "98110 0010", "F", "Monthly", day(9), "1,600", "1,600", "7 pm"],
    ["KF-207", "Manoj Tiwari", "9.811E+09", "M", "Half-yearly", day(120), "8,000", "8,000", "6 am"],
  ];
  return rows.map((r) => r.join("\t")).join("\n");
}
