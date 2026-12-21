import { awbPdf } from "@/lib/awbRoute";

export async function GET(request: Request, { params }: { params: Promise<{ fileNumber: string; id: string }> }) {
  const { fileNumber, id } = await params;
  return awbPdf("hawb", request, fileNumber, id);
}
