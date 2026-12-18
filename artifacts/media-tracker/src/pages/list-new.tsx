import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  useCreateCustomList,
  getGetCustomListsQueryKey,
  type CustomListInput,
  type ListRules,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, ChevronLeft } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { ListsSectionLayout } from "@/components/lists/lists-section-layout";
import {
  buildListRulesFromState,
  createSmartListRulesState,
  SmartListRulesFields,
} from "@/components/lists/smart-list-rules-fields";

function parseInitialRules(): ListRules {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("rules");
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ListRules;
  } catch {
    return {};
  }
}

export function ListNewPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const initialRules = useMemo(() => parseInitialRules(), []);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"manual" | "smart">(
    Object.keys(initialRules).length > 0 ? "smart" : "manual",
  );
  const [rules, setRules] = useState(() => createSmartListRulesState(initialRules));

  const createList = useCreateCustomList();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const payload: CustomListInput = {
      name: name.trim(),
      description: description.trim() || null,
      kind,
      ...(kind === "smart" ? { smartMode: rules.smartMode, rules: buildListRulesFromState(rules) } : {}),
    };

    createList.mutate(
      { data: payload },
      {
        onSuccess: (created) => {
          queryClient.invalidateQueries({ queryKey: getGetCustomListsQueryKey() });
          setLocation(`/lists/${created.id}`);
        },
      },
    );
  };

  return (
    <ListsSectionLayout
      activeSection="collections"
      contextTabs={
        <Link href="/lists/collections" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
          Back to My Lists
        </Link>
      }
    >
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">New list</h1>
          <p className="mt-1 text-muted-foreground">
            Create a manual list or save watchlist filters as a smart list.
          </p>
        </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="list-name">Name</Label>
          <Input
            id="list-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Swedish films, Time travel, ..."
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="list-desc">Description (optional)</Label>
          <Textarea
            id="list-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </div>

        <div className="space-y-2">
          <Label>List type</Label>
          <div className="flex bg-muted rounded-lg p-1 w-fit">
            <Button
              type="button"
              variant={kind === "manual" ? "default" : "ghost"}
              size="sm"
              onClick={() => setKind("manual")}
            >
              Manual
            </Button>
            <Button
              type="button"
              variant={kind === "smart" ? "default" : "ghost"}
              size="sm"
              onClick={() => setKind("smart")}
            >
              Smart (rules)
            </Button>
          </div>
        </div>

        {kind === "smart" && (
          <SmartListRulesFields value={rules} onChange={setRules} idPrefix="list" />
        )}

        <Button type="submit" disabled={createList.isPending || !name.trim()}>
          {createList.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          Create list
        </Button>
      </form>
      </div>
    </ListsSectionLayout>
  );
}
