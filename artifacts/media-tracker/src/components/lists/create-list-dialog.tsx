import { useState } from "react";
import { useLocation } from "wouter";
import {
  useCreateCustomList,
  getGetCustomListsQueryKey,
  type CustomListInput,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";
import {
  buildListRulesFromState,
  createSmartListRulesState,
  SmartListRulesFields,
  type SmartListRulesState,
} from "@/components/lists/smart-list-rules-fields";

interface CreateListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateListDialog({ open, onOpenChange }: CreateListDialogProps) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const createList = useCreateCustomList();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"manual" | "smart">("manual");
  const [rules, setRules] = useState<SmartListRulesState>(() => createSmartListRulesState());

  const reset = () => {
    setName("");
    setDescription("");
    setKind("manual");
    setRules(createSmartListRulesState());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const payload: CustomListInput = {
      name: name.trim(),
      description: description.trim() || null,
      kind,
      ...(kind === "smart"
        ? { smartMode: rules.smartMode, rules: buildListRulesFromState(rules) }
        : {}),
    };

    createList.mutate(
      { data: payload },
      {
        onSuccess: (created) => {
          queryClient.invalidateQueries({ queryKey: getGetCustomListsQueryKey() });
          reset();
          onOpenChange(false);
          setLocation(`/lists/${created.id}`);
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className={`flex max-h-[90vh] flex-col gap-4 overflow-hidden ${kind === "smart" ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <DialogHeader>
          <DialogTitle>Create new list</DialogTitle>
          <DialogDescription>
            {kind === "smart"
              ? "Add filter rules here. Live lists keep matching titles; snapshot lists freeze until you refresh."
              : "Create a manual list, or switch to smart rules without leaving this dialog."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="space-y-2">
              <Label htmlFor="quick-list-name">List name</Label>
              <Input
                id="quick-list-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Summer watchlist"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="quick-list-desc">Description (optional)</Label>
              <Textarea
                id="quick-list-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Add description..."
              />
            </div>

            <div className="space-y-2">
              <Label>List type</Label>
              <div className="flex w-fit rounded-lg bg-muted p-1">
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

            {kind === "smart" ? (
              <SmartListRulesFields
                value={rules}
                onChange={setRules}
                idPrefix="dialog-list"
              />
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createList.isPending || !name.trim()}>
              {createList.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Create list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
