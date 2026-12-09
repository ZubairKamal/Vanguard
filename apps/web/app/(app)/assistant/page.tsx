'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { SendHorizonal, ShieldCheck } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { AssistantAnswer, AssistantCapabilities } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

interface Turn {
  question: string;
  answer: AssistantAnswer;
}

export default function AssistantPage() {
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);

  const { data: caps } = useQuery({
    queryKey: ['assistant-capabilities'],
    queryFn: () => apiFetch<AssistantCapabilities>('/assistant/capabilities'),
  });

  const ask = useMutation({
    mutationFn: (q: string) =>
      apiFetch<AssistantAnswer>('/assistant/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      }),
    onSuccess: (answer, q) => setTurns((t) => [...t, { question: q, answer }]),
    onError: () =>
      setTurns((t) => [
        ...t,
        {
          question: question,
          answer: { answer: 'Something went wrong — please try again.', intent: null, allowed: false },
        },
      ]),
  });

  const submit = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || ask.isPending) return;
    setQuestion('');
    ask.mutate(trimmed);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" /> Ask Assistant
          </CardTitle>
          <CardDescription>
            Read-only helper for the job board. Answers Roman Urdu or English questions using
            predefined, permission-checked reports — it cannot change any data.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {caps && (
            <div className="flex flex-wrap gap-2">
              {caps.intents.flatMap((i) => i.examples).map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => submit(ex)}
                  className="rounded-full border px-3 py-1 text-xs hover:bg-accent"
                >
                  {ex}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit(question);
            }}
          >
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. is mahine kaunse jobs delay ho rahe hain?"
              maxLength={500}
            />
            <Button type="submit" disabled={ask.isPending || !question.trim()}>
              <SendHorizonal className="h-4 w-4" />
            </Button>
          </form>
        </CardContent>
      </Card>

      {turns.length === 0 && (
        <Skeleton className="h-24 w-full" />
      )}

      {turns.map((t, i) => (
        <Card key={i}>
          <CardContent className="flex flex-col gap-2 pt-6">
            <div className="text-sm font-medium">{t.question}</div>
            <div className="whitespace-pre-line text-sm text-muted-foreground">
              {t.answer.answer}
            </div>
            <div className="flex gap-2">
              {t.answer.intent && <Badge variant="outline">{t.answer.intent}</Badge>}
              {!t.answer.allowed && <Badge variant="destructive">no permission</Badge>}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
