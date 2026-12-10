"use client";

import { Download, FileArchive, Loader2 } from "lucide-react";
import { useExtracted } from "next-intl";
import { useState } from "react";
import { toast } from "@/components/ui/sonner";
import { Button } from "../../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../../components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../../components/ui/tooltip";
import { getTimezone, useStore } from "../../../../lib/store";
import { exportCsv } from "./Export";

export function ShareExportButton() {
  const t = useExtracted();
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const { time, filters, site } = useStore();

  const handleExportCsv = async () => {
    if (!site) {
      toast.error(t("No site selected"));
      return;
    }

    setIsExportingCsv(true);

    try {
      const fileCount = await exportCsv({ site, time, filters, timeZone: getTimezone() });
      toast.success(t("Exported {fileCount} files", { fileCount: String(fileCount) }));
    } catch (error) {
      console.error("Export failed:", error);
      toast.error(error instanceof Error ? error.message : t("Export failed. Please try again."));
    } finally {
      setIsExportingCsv(false);
    }
  };

  return (
    <div className="hidden md:block">
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="icon" className="h-8 w-8">
                {isExportingCsv ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("Export data")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="max-w-[400px]">
          <DropdownMenuItem onClick={handleExportCsv} disabled={isExportingCsv}>
            <FileArchive className="h-4 w-4 mr-2" />
            {isExportingCsv ? t("Exporting...") : t("Export as CSV (ZIP)")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
