import { awbGenerate, awbList } from "@/lib/awbRoute";

interface RouteParams {
  params: Promise<{ fileNumber: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const { fileNumber } = await params;
  return awbList("mawb", fileNumber);
}

export async function POST(request: Request, { params }: RouteParams) {
  const { fileNumber } = await params;
  return awbGenerate("mawb", request, fileNumber);
}
