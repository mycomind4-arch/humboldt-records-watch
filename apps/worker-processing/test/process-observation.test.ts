import { describe, expect, it } from "vitest";
import type { NormalizedRecordInput } from "@records-watch/source-contracts";
import {
  processObservation,
  type ProcessingJob,
  type ProcessingTransaction,
} from "../src/process-observation.js";

const observationId = "11111111-1111-4111-8111-111111111111";
const recordId = "22222222-2222-4222-8222-222222222222";
const tenantId = "33333333-3333-4333-8333-333333333333";
const sourceId = "44444444-4444-4444-8444-444444444444";
const jobId = "55555555-5555-4555-8555-555555555555";

function normalized(): NormalizedRecordInput {
  return {
    recordType: "agenda_item",
    externalId: "za-2026-07-16",
    naturalKey: "za-2026-07-16",
    sourceUrl: "https://humboldtgov.org/AgendaCenter/ViewFile/Agenda/_07162026-1",
    parserVersion: "1.0.0",
    normalizedData: {
      title: "Zoning Administrator meeting",
      descriptionText: "Regular meeting",
      publishedAt: "2026-07-10T19:00:00.000Z",
      publishedText: "Fri, 10 Jul 2026 12:00:00 -0700",
      meetingBody: "Zoning Administrator",
      meetingDate: "2026-07-16",
      datePrecision: "day",
      status: "scheduled",
      documentUrls: ["https://humboldtgov.org/agenda.pdf"],
      documents: [
        {
          url: "https://humboldtgov.org/agenda.pdf",
          kind: "agenda",
          label: "Agenda",
        },
      ],
    },
    normalizedHash: "0".repeat(64),
  };
}

function job(): ProcessingJob {
  return {
    id: jobId,
    tenantId,
    sourceId,
    observationId,
    actorId: null,
  };
}

describe("observation processing transaction", () => {
  it("creates, links, audits, and completes a new record in one transaction", async () => {
    const events: string[] = [];
    const tx: ProcessingTransaction = {
      getObservation: async () => ({
        id: observationId,
        tenantId,
        sourceId,
        retrievedAt: new Date("2026-07-19T09:00:00.000Z"),
        parserVersion: "1.0.0",
        coverage: "complete",
        responseMetadata: {},
      }),
      getDocumentVersions: async () => ({
        "https://humboldtgov.org/agenda.pdf": "a".repeat(64),
      }),
      lockRecord: async () => null,
      insertRecord: async () => {
        events.push("record.insert");
        return recordId;
      },
      updateRecord: async () => {
        throw new Error("new records must not be updated");
      },
      linkObservation: async () => {
        events.push("observation.link");
      },
      insertChangeEvent: async (input) => {
        events.push(`change.${input.changeType}`);
        return "66666666-6666-4666-8666-666666666666";
      },
      appendAuditEvent: async (input) => {
        events.push(`audit.${input.action}`);
      },
      completeJob: async () => {
        events.push("job.complete");
      },
    };

    const result = await processObservation(
      {
        adapter: { normalize: async () => [normalized()] },
        withTransaction: async (_tenant, work) => {
          events.push("transaction.begin");
          const value = await work(tx);
          events.push("transaction.commit");
          return value;
        },
        now: () => new Date("2026-07-19T09:05:00.000Z"),
      },
      job(),
    );

    expect(result).toEqual({
      observationId,
      recordsProcessed: 1,
      changeEventsCreated: 1,
    });
    expect(events).toEqual([
      "transaction.begin",
      "record.insert",
      "observation.link",
      "change.new_record",
      "audit.normalized_record_changed",
      "job.complete",
      "transaction.commit",
    ]);
  });

  it("updates the current observation without emitting a duplicate change", async () => {
    const events: string[] = [];
    const next = normalized();
    const tx: ProcessingTransaction = {
      getObservation: async () => ({
        id: observationId,
        tenantId,
        sourceId,
        retrievedAt: new Date("2026-07-19T09:00:00.000Z"),
        parserVersion: "1.0.0",
        coverage: "complete",
        responseMetadata: {},
      }),
      getDocumentVersions: async () => ({}),
      lockRecord: async () => ({
        id: recordId,
        currentObservationId: "77777777-7777-4777-8777-777777777777",
        normalizedData: next.normalizedData,
        normalizedHash: next.normalizedHash,
        coverage: "complete",
      }),
      insertRecord: async () => {
        throw new Error("existing records must not be inserted");
      },
      updateRecord: async () => {
        events.push("record.update");
      },
      linkObservation: async () => {
        events.push("observation.link");
      },
      insertChangeEvent: async () => {
        throw new Error("identical hashes must not create a change");
      },
      appendAuditEvent: async () => {
        throw new Error("no material change means no audit change event");
      },
      completeJob: async () => {
        events.push("job.complete");
      },
    };

    const result = await processObservation(
      {
        adapter: { normalize: async () => [next] },
        withTransaction: async (_tenant, work) => work(tx),
        now: () => new Date("2026-07-19T09:05:00.000Z"),
      },
      job(),
    );

    expect(result.changeEventsCreated).toBe(0);
    expect(events).toEqual([
      "record.update",
      "observation.link",
      "job.complete",
    ]);
  });
});
