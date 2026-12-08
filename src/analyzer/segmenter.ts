import type { RawMessage, SegmentationReason } from './types.ts';

export interface SegmentedConversation {
  id: string;
  segmentationReason: SegmentationReason;
  messages: RawMessage[];
}

export interface SegmentOptions {
  gapMinutes: number;
}

function compareMessages(a: RawMessage, b: RawMessage): number {
  if (a.timestamp && b.timestamp) {
    const diff = a.timestamp.getTime() - b.timestamp.getTime();
    if (diff !== 0) return diff;
  }
  return a.index - b.index;
}

export function segmentIntoConversations(
  messages: RawMessage[],
  options: SegmentOptions,
): SegmentedConversation[] {
  if (messages.length === 0) return [];

  const gapMs = Math.max(1, options.gapMinutes) * 60 * 1000;

  // Separate messages with explicit conversation IDs from those requiring heuristic segmentation.
  const explicitGroups = new Map<string, RawMessage[]>();
  const explicitOrder: string[] = [];
  const implicitMessages: RawMessage[] = [];

  for (const msg of messages) {
    if (msg.conversationId && msg.conversationId.trim().length > 0) {
      const key = msg.conversationId.trim();
      let bucket = explicitGroups.get(key);
      if (!bucket) {
        bucket = [];
        explicitGroups.set(key, bucket);
        explicitOrder.push(key);
      }
      bucket.push(msg);
    } else {
      implicitMessages.push(msg);
    }
  }

  const results: SegmentedConversation[] = [];

  for (const convId of explicitOrder) {
    const bucket = explicitGroups.get(convId)!;
    bucket.sort(compareMessages);
    results.push({
      id: convId,
      segmentationReason: 'explicit_id',
      messages: bucket,
    });
  }

  if (implicitMessages.length > 0) {
    const sortedImplicit = [...implicitMessages].sort(compareMessages);
    const implicitSegments = segmentImplicitStream(sortedImplicit, gapMs);
    const existingIds = new Set(results.map((r) => r.id));

    let seq = 1;
    for (const seg of implicitSegments) {
      let generatedId = `conv-${String(seq).padStart(3, '0')}`;
      while (existingIds.has(generatedId)) {
        seq++;
        generatedId = `conv-${String(seq).padStart(3, '0')}`;
      }
      existingIds.add(generatedId);
      seq++;

      results.push({
        id: generatedId,
        segmentationReason: seg.reason,
        messages: seg.messages,
      });
    }
  }

  // Order final conversations chronologically by first message timestamp (or first message index).
  results.sort((a, b) => compareMessages(a.messages[0], b.messages[0]));

  return results;
}

function segmentImplicitStream(
  sortedMessages: RawMessage[],
  gapMs: number,
): Array<{ reason: SegmentationReason; messages: RawMessage[] }> {
  const segments: Array<{ reason: SegmentationReason; messages: RawMessage[] }> = [];
  let current: RawMessage[] = [];
  let currentReason: SegmentationReason = 'single_stream';

  const commit = () => {
    if (current.length > 0) {
      segments.push({ reason: currentReason, messages: current });
      current = [];
    }
  };

  for (const msg of sortedMessages) {
    if (current.length === 0) {
      current.push(msg);
      currentReason = msg.precededByDelimiter ? 'delimiter' : 'single_stream';
      continue;
    }

    const prev = current[current.length - 1];
    let splitReason: SegmentationReason | null = null;

    if (msg.precededByDelimiter) {
      splitReason = 'delimiter';
    } else if (msg.userId && prev.userId && msg.userId !== prev.userId) {
      splitReason = 'user_change';
    } else if (
      msg.timestamp &&
      prev.timestamp &&
      msg.timestamp.getTime() - prev.timestamp.getTime() > gapMs
    ) {
      splitReason = 'inactivity_gap';
    } else if (
      msg.role === 'system' &&
      current.some((m) => m.role === 'user' || m.role === 'assistant')
    ) {
      splitReason = 'system_reset';
    }

    if (splitReason) {
      commit();
      current = [msg];
      currentReason = splitReason;
    } else {
      current.push(msg);
    }
  }

  commit();
  return segments;
}
