/** Test published artifacts in an isolated consumer with native ESM and stdio. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ts from "typescript";
import { packPackages, manifests } from "./package-artifacts.mjs";

const root = resolve(import.meta.dirname, "..");
const stage = await mkdtemp(join(tmpdir(), "hacienda-packed-"));
function run(command, args, cwd) {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      timeout: 180000,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    throw new Error(`${command} failed: ${error.stdout ?? ""} ${error.stderr ?? error.message}`, {
      cause: error,
    });
  }
}

/** Default SDK install (without the CLI) must not carry the optional PKCS#12
 * parser, and the loader must fail closed with an actionable error when a
 * consumer did not opt in. */
async function assertOptionalForgeAbsent(tarballs, stage) {
  const consumer = join(stage, "consumer-without-forge");
  await mkdir(consumer);
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const withoutCli = tarballs.filter((file) => !/hacienda-cli-[^/]*\.tgz$/.test(file));
  assert.equal(withoutCli.length, tarballs.length - 1);
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...withoutCli], consumer);
  assert.equal(
    existsSync(join(consumer, "node_modules", "node-forge")),
    false,
    "the default install must not include node-forge",
  );
  await writeFile(
    join(consumer, "no-forge.mjs"),
    `
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { loadP12 } from "@dojocoding/hacienda-sdk";
const pin = "secret-pin-1234";
const failure = await loadP12(Buffer.from("not a valid p12"), pin).then(() => null, (error) => error);
assert.ok(failure, "loadP12 must reject when the optional parser is absent");
assert.equal(failure.name, "SigningError");
assert.equal(failure.code, "SIGNING_FAILED");
assert.match(failure.message, /node-forge/);
assert.match(failure.message, /npm install/);
assert.equal(failure.message.includes(pin), false, "the error must not echo the PIN");
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
assert.equal(
  Object.keys(lock.packages ?? {}).some((key) => key.endsWith("node_modules/node-forge")),
  false,
  "node-forge must not be installed",
);
const auditRun = spawnSync("npm", ["audit", "--omit=dev", "--json"], { encoding: "utf8", timeout: 120000 });
assert.ok(auditRun.stdout, "npm audit must return JSON: " + auditRun.stderr);
const audit = JSON.parse(auditRun.stdout);
assert.equal(audit.vulnerabilities?.["node-forge"], undefined, "node-forge must not be audited");
assert.equal(JSON.stringify(audit).includes("GHSA-86w9-cpqp-85rv"), false, "the node-forge advisory must not appear");
console.log("Optional node-forge boundary passed: default install has no parser, fails closed, and audits clean.");
`,
  );
  process.stdout.write(run(process.execPath, ["no-forge.mjs"], consumer));
}

/** A default CLI install (shared, SDK and CLI, with no direct node-forge) must
 * still sign: the CLI owns the PKCS#12 parser dependency for `sign`/`submit`. */
async function assertCliSignsWithoutDirectForge(tarballs, stage, unsignedXml) {
  const consumer = join(stage, "consumer-cli-default");
  await mkdir(consumer);
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const selected = tarballs.filter((file) => /hacienda-(shared|sdk|cli)-[^/]*\.tgz$/.test(file));
  assert.equal(selected.length, 3);
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...selected], consumer);
  const manifest = JSON.parse(await readFile(join(consumer, "package.json"), "utf8"));
  assert.equal(
    manifest.dependencies?.["node-forge"],
    undefined,
    "consumer must not depend on node-forge directly",
  );
  await copyFile(unsignedXml, join(consumer, "invoice.xml"));
  run(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      "synthetic.key",
      "-out",
      "synthetic.crt",
      "-days",
      "1",
      "-subj",
      "/CN=Offline packed CLI consumer",
      "-addext",
      "basicConstraints=critical,CA:FALSE",
    ],
    consumer,
  );
  run(
    "openssl",
    [
      "pkcs12",
      "-export",
      "-legacy",
      "-inkey",
      "synthetic.key",
      "-in",
      "synthetic.crt",
      "-out",
      "synthetic.p12",
      "-passout",
      "pass:synthetic",
    ],
    consumer,
  );
  const output = run(
    join(consumer, "node_modules", ".bin", "hacienda"),
    [
      "sign",
      "invoice.xml",
      "--p12",
      "synthetic.p12",
      "--pin",
      "synthetic",
      "--output",
      "signed.xml",
      "--json",
    ],
    consumer,
  );
  const result = JSON.parse(output);
  assert.equal(result.success, true, output);
  const signed = await readFile(join(consumer, "signed.xml"), "utf8");
  assert.match(signed, /<(?:\w+:)?Signature\b/);
  assert.match(signed, /<(?:\w+:)?QualifyingProperties\b/);
  console.log(
    "Default CLI install signs with the generated test P12 without a direct node-forge dependency.",
  );
}

try {
  const packIndex = process.argv.indexOf("--pack-dir");
  const packed = packIndex < 0 ? join(stage, "packed") : resolve(process.argv[packIndex + 1]);
  const consumer = join(stage, "consumer");
  await mkdir(consumer);
  if (packIndex < 0) await packPackages(root, packed);
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const tarballs = (await readdir(packed))
    .filter((name) => name.endsWith(".tgz"))
    .map((name) => join(packed, name));
  assert.equal(tarballs.length, 4);
  run(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      ...tarballs,
      "typescript@5.9.3",
      "@types/node@22",
      "node-forge@^1.4.4",
    ],
    consumer,
  );
  const expected = await manifests(root);
  for (const pkg of expected) {
    const installed = JSON.parse(
      await readFile(join(consumer, "node_modules", pkg.name, "package.json"), "utf8"),
    );
    assert.equal(installed.version, pkg.version);
    assert.equal(installed.engines.node, ">=22.12");
    assert.equal(installed.publishConfig.access, "public");
    assert.equal(Object.keys(installed.exports["."])[0], "types");
    for (const [name, version] of Object.entries(installed.dependencies ?? {})) {
      assert.ok(!version.startsWith("workspace:"));
      const dependency = expected.find((item) => item.name === name);
      if (dependency) assert.equal(version, dependency.version);
    }
  }
  await readFile(join(consumer, "node_modules/@dojocoding/hacienda-sdk/MIGRATION-v4.4.md"), "utf8");
  const readme = await readFile(join(root, "packages/sdk/README.md"), "utf8");
  const example = readme.split("```ts\n")[1].split("```")[0];
  await writeFile(
    join(consumer, "consumer.ts"),
    example +
      '\nimport {isBusinessDay,addBusinessDays,verifySignedDocumentXml,parseDocumentXml,FileDocumentStore,assignSequenceWithDocument,getAssignedDocument} from "@dojocoding/hacienda-sdk";\nimport {MoneyInputSchema,MonetaryTextSchema} from "@dojocoding/hacienda-shared";\nexport const reviewedContracts={isBusinessDay,addBusinessDays,verifySignedDocumentXml,parseDocumentXml,FileDocumentStore,assignSequenceWithDocument,getAssignedDocument,MoneyInputSchema,MonetaryTextSchema};\n' +
      '\nconst issuedUsernameClient = new HaciendaClient({ environment: Environment.Sandbox, credentials: { username: \"cpf-01-1234-5678@stag.comprobanteselectronicos.go.cr\", password: \"synthetic\" } });\nexport { issuedUsernameClient };\n' +
      '\nimport { createServer } from "@dojocoding/hacienda-mcp";\nimport { FacturaElectronicaSchema } from "@dojocoding/hacienda-shared";\nexport const extra = {createServer, FacturaElectronicaSchema};\n' +
      '\nimport { createLegacyCalculator, round5, round5HalfUp, LEGACY_ROUNDING_MODES, DEFAULT_LEGACY_ROUNDING_MODE, type LegacyRoundingMode, type LegacyCalculationOptions, type LegacyCalculator, type LineItemInput } from "@dojocoding/hacienda-sdk";\nconst halfUpMode: LegacyRoundingMode = "half-up";\nconst halfUpOptions: LegacyCalculationOptions = { roundingMode: halfUpMode };\nexport const halfUpCalculator: LegacyCalculator = createLegacyCalculator(halfUpOptions);\nexport const pointFreeLegacyLines = (items: LineItemInput[]) => items.map(halfUpCalculator.calculateLineItemTotals);\nexport const legacyRoundingContract = { round5, round5HalfUp, LEGACY_ROUNDING_MODES, DEFAULT_LEGACY_ROUNDING_MODE };\n// @ts-expect-error unknown legacy rounding modes are rejected at compile time\nexport const invalidLegacyMode = createLegacyCalculator({ roundingMode: "half-even" });\n' +
      '\nimport { calculateExactFe, calculateRetainedExactFe, buildExactFacturaXml, type ExactFeInput, type RetainedExactFeInput } from "@dojocoding/hacienda-sdk";\nimport { ExactFeInputSchema, RetainedExactFeInputSchema, ExactFeCalculatedSchema } from "@dojocoding/hacienda-shared";\nexport const exactFeContract = (input: ExactFeInput) => ({ calculated: ExactFeCalculatedSchema.parse(calculateExactFe(ExactFeInputSchema.parse(input))), xml: buildExactFacturaXml(input) });\n' +
      "\nexport const retainedFeReadContract = (input: RetainedExactFeInput) => calculateRetainedExactFe(RetainedExactFeInputSchema.parse(input));\n" +
      '\nimport { RetainedExactFeCalculatedSchema, type RetainedExactFeCalculated } from "@dojocoding/hacienda-shared";\nexport const retainedFeCalculatedContract = (input: RetainedExactFeInput): RetainedExactFeCalculated => RetainedExactFeCalculatedSchema.parse(calculateRetainedExactFe(input));\n// MedioPago is optional in current input and calculated types (exempt 02/08/10).\nexport const optionalPayment: ExactFeInput["medioPago"] = undefined;\nexport const optionalSummaryPayment: ReturnType<typeof calculateExactFe>["resumenFactura"]["medioPago"] = undefined;\n' +
      '\nimport { calculateExactTe, buildExactTiqueteXml, type ExactTeInput } from "@dojocoding/hacienda-sdk";\nimport { ExactTeInputSchema } from "@dojocoding/hacienda-shared";\nexport const exactTeContract = (input: ExactTeInput) => ({ calculated: calculateExactTe(ExactTeInputSchema.parse(input)), xml: buildExactTiqueteXml(input) });\n' +
      '\nimport { calculateExactFecUsedPersonalGoodsNonSubject, buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml, type ExactFecUsedPersonalGoodsNonSubjectInput } from "@dojocoding/hacienda-sdk";\nimport { ExactFecUsedPersonalGoodsNonSubjectInputSchema } from "@dojocoding/hacienda-shared";\nexport const usedPersonalContract = (input: ExactFecUsedPersonalGoodsNonSubjectInput) => ({calculated:calculateExactFecUsedPersonalGoodsNonSubject(ExactFecUsedPersonalGoodsNonSubjectInputSchema.parse(input)),xml:buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml(input)});\n' +
      '\nimport { calculateExactFecForeignServiceIva13, buildExactFacturaCompraForeignServiceIva13Xml, type ExactFecForeignServiceIva13Input } from "@dojocoding/hacienda-sdk";\nimport { ExactFecForeignServiceIva13InputSchema } from "@dojocoding/hacienda-shared";\nexport const foreignServiceContract = (input: ExactFecForeignServiceIva13Input) => ({calculated:calculateExactFecForeignServiceIva13(ExactFecForeignServiceIva13InputSchema.parse(input)),xml:buildExactFacturaCompraForeignServiceIva13Xml(input)});\n' +
      '\nimport { calculateExactFec, buildExactFacturaCompraXml, type ExactFecInput } from "@dojocoding/hacienda-sdk";\nimport { ExactFecInputSchema } from "@dojocoding/hacienda-shared";\nexport const exactFecContract = (input: ExactFecInput) => ({ calculated: calculateExactFec(ExactFecInputSchema.parse(input)), xml: buildExactFacturaCompraXml(input) });\n' +
      '\nimport { calculateExactNd, buildExactNotaDebitoXml, type ExactNdInput } from "@dojocoding/hacienda-sdk";\nimport { ExactNdInputSchema } from "@dojocoding/hacienda-shared";\nexport const exactNdContract = (input: ExactNdInput) => ({ calculated: calculateExactNd(ExactNdInputSchema.parse(input)), xml: buildExactNotaDebitoXml(input) });\n' +
      '\nimport { calculateExactNcPartial, buildExactNotaCreditoPartialXml, type ExactNcPartialInput, calculateExactFeReplacement, buildExactFacturaReplacementXml, type ExactFeReplacementInput } from "@dojocoding/hacienda-sdk";\nimport { ExactNcPartialInputSchema, ExactFeReplacementInputSchema } from "@dojocoding/hacienda-shared";\nexport const partialContract = (input: ExactNcPartialInput) => ({calculated: calculateExactNcPartial(ExactNcPartialInputSchema.parse(input)), xml: buildExactNotaCreditoPartialXml(input)});\nexport const replacementContract = (input: ExactFeReplacementInput) => ({calculated: calculateExactFeReplacement(ExactFeReplacementInputSchema.parse(input)), xml: buildExactFacturaReplacementXml(input)});\n' +
      '\nimport { buildExactMensajeReceptorXml, type ExactRecipientMessageInput } from "@dojocoding/hacienda-sdk";\nimport { ExactRecipientMessageInputSchema } from "@dojocoding/hacienda-shared";\nexport const recipientContract = (input: ExactRecipientMessageInput) => buildExactMensajeReceptorXml(ExactRecipientMessageInputSchema.parse(input));\n' +
      '\nimport { calculateExactNcTotal, buildExactNotaCreditoTotalXml, type ExactNcTotalInput } from "@dojocoding/hacienda-sdk";\nimport { ExactNcTotalInputSchema } from "@dojocoding/hacienda-shared";\nexport const exactNcContract = (input: ExactNcTotalInput) => ({ calculated: calculateExactNcTotal(ExactNcTotalInputSchema.parse(input)), xml: buildExactNotaCreditoTotalXml(input) });\n' +
      '\nimport { calculateDecimalDocument, calculateDecimalLineItemTotals, calculateDecimalInvoiceSummary, buildDecimalDocumentXml, buildDecimalFacturaXml, type DecimalLineSource } from "@dojocoding/hacienda-sdk";\nimport { DecimalDocumentInputSchema, DecimalDocumentCalculatedSchema, DecimalMoneySchema, DecimalExoneratedRateSchema, DecimalSpecificPercentageSchema, DecimalTaxInputSchema, type DecimalDocumentInput, type DecimalDocumentCalculated, type DecimalCurrency } from "@dojocoding/hacienda-shared";\nexport const decimalContract = (input: DecimalDocumentInput): { calculated: DecimalDocumentCalculated; xml: string } => ({ calculated: DecimalDocumentCalculatedSchema.parse(calculateDecimalDocument(DecimalDocumentInputSchema.parse(input))), xml: buildDecimalDocumentXml(input) });\nexport const decimalLineContract = (line: DecimalLineSource, currency: DecimalCurrency) => calculateDecimalInvoiceSummary([calculateDecimalLineItemTotals(line)], currency).totalComprobante;\nexport const decimalSchemas = { buildDecimalFacturaXml, DecimalMoneySchema, DecimalExoneratedRateSchema, DecimalSpecificPercentageSchema, DecimalTaxInputSchema };\n',
  );
  await writeFile(
    join(consumer, "history-consumer.ts"),
    `
import {listComprobantes,getComprobante,type HistoryRequestOptions} from "@dojocoding/hacienda-sdk";
import {ComprobantesQuerySchema,ComprobanteMetadataSchema,type ComprobantesListResponse,type ComprobanteDetail} from "@dojocoding/hacienda-shared";
export const history={listComprobantes,getComprobante,ComprobantesQuerySchema,ComprobanteMetadataSchema};
export type Contract={page:ComprobantesListResponse;detail:ComprobanteDetail;options:HistoryRequestOptions};
// @ts-expect-error unsupported history dates must migrate before authentication
const unsupported:Parameters<typeof listComprobantes>[1]={fechaEmisionDesde:"2026-01-01"};
void unsupported;
import {type Scope,fetchWithTimeout,type FetchWithTimeoutOptions,reconcileByClave,type ReconcileResult,classifyOutcome,type DeliveryOutcome,parseCallbackPayload,type ParsedCallbackPayload} from "@dojocoding/hacienda-sdk";
import {FileSubmissionIdentityStore,createDefaultSubmissionIdentityStore,guardSubmissionIdentity,signedXmlSha256,SubmissionIdentityError,type SubmissionIdentityStore,type SubmissionIdentityRecord,type SubmissionIdentityClaim,type SubmissionIdentityErrorReason,type ReconcileNotFound,type SubmitDocumentOptions} from "@dojocoding/hacienda-sdk";
export const identityContracts={FileSubmissionIdentityStore,createDefaultSubmissionIdentityStore,guardSubmissionIdentity,signedXmlSha256,SubmissionIdentityError};
export type IdentityContract={store:SubmissionIdentityStore;record:SubmissionIdentityRecord;claim:SubmissionIdentityClaim;reason:SubmissionIdentityErrorReason;submit:SubmitDocumentOptions};
// @ts-expect-error a not_found reconciliation can never be conclusive
const conclusiveNotFound:ReconcileNotFound={kind:"not_found",conclusive:true,httpStatus:404,evidence:"http_404",observedAt:"2026-01-01T00:00:00.000Z"};
void conclusiveNotFound;
const timeoutOptions:FetchWithTimeoutOptions={timeoutMs:1000,redirect:"error"};
export const serviceContracts={fetchWithTimeout,timeoutOptions,reconcileByClave,classifyOutcome,parseCallbackPayload};
export type ServiceContract={scope:Scope;reconcile:ReconcileResult;outcome:DeliveryOutcome;callback:ParsedCallbackPayload;fetched:ReturnType<typeof fetchWithTimeout>};
import {getFamilySupport,assertSubmittableDocument,detectDocumentFamily,UnsupportedDocumentFamilyError,type FamilySupport,type DocumentFamily} from "@dojocoding/hacienda-sdk";
export const familyGate={getFamilySupport,assertSubmittableDocument,detectDocumentFamily,UnsupportedDocumentFamilyError};
export type FamilyContract={row:FamilySupport;family:DocumentFamily;refused:UnsupportedDocumentFamilyError["family"]};
`,
  );
  for (const resolution of ["NodeNext", "Bundler"]) {
    await writeFile(
      join(consumer, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2023",
          module: resolution === "NodeNext" ? "NodeNext" : "ESNext",
          moduleResolution: resolution,
          strict: true,
          skipLibCheck: false,
          noEmit: true,
          types: ["node"],
        },
        include: ["consumer.ts", "history-consumer.ts"],
      }),
    );
    run(
      process.execPath,
      [join(consumer, "node_modules/typescript/bin/tsc"), "--pretty", "false"],
      consumer,
    );
  }
  const fixtureSource = await readFile(
    join(root, "packages/sdk/src/__fixtures__/invoices.ts"),
    "utf8",
  );
  // Fixtures now generate coherent identities. Resolve their helper through the
  // installed public SDK rather than depending on repository source paths.
  const identitySource = (
    await readFile(join(root, "packages/sdk/src/__fixtures__/identity.ts"), "utf8")
  )
    .replaceAll("../clave/build-clave.js", "@dojocoding/hacienda-sdk")
    .replaceAll("../clave/types.js", "@dojocoding/hacienda-sdk");
  await writeFile(
    join(consumer, "identity.js"),
    ts.transpileModule(identitySource, { compilerOptions: { module: ts.ModuleKind.ESNext } })
      .outputText,
  );
  await writeFile(
    join(consumer, "fixtures.mjs"),
    ts.transpileModule(fixtureSource, { compilerOptions: { module: ts.ModuleKind.ESNext } })
      .outputText,
  );
  await writeFile(
    join(consumer, "smoke.mjs"),
    `
import assert from "node:assert/strict";
import {writeFile, readFile} from "node:fs/promises";
import {execFileSync,spawnSync} from "node:child_process";
import {SIMPLE_INVOICE} from "./fixtures.mjs";
import {calculateExactFecUsedPersonalGoodsNonSubject,buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml,buildExactMensajeReceptorXml,calculateExactFecForeignServiceIva13,buildExactFacturaCompraForeignServiceIva13Xml,calculateExactNcPartial,buildExactNotaCreditoPartialXml,calculateExactFeReplacement,buildExactFacturaReplacementXml,calculateExactFec,buildExactFacturaCompraXml,calculateExactNd,buildExactNotaDebitoXml,calculateExactTe,buildExactTiqueteXml,HttpClient,listComprobantes,getComprobante,calculateExactNcTotal,buildExactNotaCreditoTotalXml,buildFacturaXml,calculateExactFe,calculateRetainedExactFe,buildExactFacturaXml,validateDocumentXml,HaciendaClient,Environment,loadCredentials,signXml,verifyHaciendaResponseXml,ResponseVerificationError} from "@dojocoding/hacienda-sdk";
import * as sharedPackage from "@dojocoding/hacienda-shared";
import {RetainedExactFeCalculatedSchema} from "@dojocoding/hacienda-shared";
import {ExactFecUsedPersonalGoodsNonSubjectInputSchema,ExactRecipientMessageInputSchema,ExactFecForeignServiceIva13InputSchema,ExactFePaymentSchema,ExactFeCalculatedSchema,ExactNcPartialInputSchema,ExactFeReplacementInputSchema,ExactFecInputSchema,ExactNdInputSchema,ExactTeInputSchema,ExactFeInputSchema,RetainedExactFeInputSchema,XADES_POLICY_URI,XADES_POLICY_HASH,XADES_POLICY_HASH_ALGORITHM,ExonerationTypeSchema,UNITS_OF_MEASURE} from "@dojocoding/hacienda-shared";
import {createServer} from "@dojocoding/hacienda-mcp";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {isBusinessDay,addBusinessDays,verifySignedDocumentXml,parseDocumentXml,FileDocumentStore,classifyOutcome,reconcileByClave,parseCallbackPayload,validateCallbackPayload,CallbackEnvelopeSchema,ValidationError,fetchWithTimeout,ScopeSchema,fingerprintScope,AuthErrorCode,ProfileSchema} from "@dojocoding/hacienda-sdk";
import {MoneyInputSchema,MonetaryTextSchema,DecimalDocumentInputSchema,DecimalDocumentCalculatedSchema,DecimalMoneySchema,DecimalExoneratedRateSchema,DecimalSpecificPercentageSchema,DecimalTaxInputSchema} from "@dojocoding/hacienda-shared";
import {calculateDecimalDocument,calculateDecimalLineItemTotals,calculateDecimalInvoiceSummary,buildDecimalDocumentXml,buildDecimalFacturaXml} from "@dojocoding/hacienda-sdk";
import {getFamilySupport,assertSubmittableDocument,UnsupportedDocumentFamilyError,submitDocument as gatedSubmit,HaciendaErrorCode,recipientMessageKey,submissionStatusKey} from "@dojocoding/hacienda-sdk";
{
  const submitStatus=Object.fromEntries(getFamilySupport().map(row=>[row.family,row.submit]));
  assert.equal(submitStatus.REP,"refused");assert.equal(submitStatus.MR,"unverified");assert.equal(submitStatus.FEC,"allowed");assert.equal(submitStatus.NC,"allowed");assert.equal(submitStatus.ND,"allowed");
  assert.throws(()=>assertSubmittableDocument({xml:"<ReciboElectronicoPago/>"}),(e)=>e instanceof UnsupportedDocumentFamilyError&&e.code===HaciendaErrorCode.UNSUPPORTED_FAMILY&&e.family==="REP");
  let gatedPosts=0;
  await assert.rejects(gatedSubmit({post:async()=>{gatedPosts++;return {status:201,headers:new Headers(),data:{}};}},{clave:"5".repeat(50),fecha:"2026-01-01T00:00:00-06:00",emisor:{tipoIdentificacion:"02",numeroIdentificacion:"3101234567"},comprobanteXml:Buffer.from("<MensajeReceptor/>").toString("base64")}),(e)=>e instanceof ValidationError&&/consecutivoReceptor/.test(e.message));
  assert.equal(gatedPosts,0);
  assert.equal(recipientMessageKey("5".repeat(50),"00100001050000000001"),"5".repeat(50)+"-00100001050000000001");assert.equal(submissionStatusKey({clave:"5".repeat(50)}),"5".repeat(50));
}
assert.equal(isBusinessDay("2026-01-01"),false);
assert.equal(isBusinessDay("2026-04-02"),false);
assert.equal(isBusinessDay("2026-08-31"),false);
assert.equal(isBusinessDay("2026-10-23T23:30:00-06:00"),true);
assert.throws(()=>addBusinessDays("2031-01-01",0));
assert.equal(MoneyInputSchema.parse("0.10000"),"0.1");
assert.equal(MonetaryTextSchema.safeParse("1e2").success,false);
assert.equal(typeof FileDocumentStore,"function");
assert.deepEqual([classifyOutcome({status:"procesando"}).kind,classifyOutcome({"ind-estado":"aceptado"}).kind,classifyOutcome(null,new Error("timeout")).kind,classifyOutcome({status:"error"}).kind],["pending","success","transport_error","unknown"]);
const issuedUsername="cpf-01-1234-5678@stag.comprobanteselectronicos.go.cr";
assert.deepEqual(loadCredentials({username:issuedUsername,password:"synthetic"}),{username:issuedUsername,password:"synthetic"});
let tokenRequests=0;
const issuedClient=new HaciendaClient({environment:Environment.Sandbox,credentials:{username:issuedUsername,password:"synthetic"},fetchFn:async(url,init)=>{
  tokenRequests++;
  assert.ok(String(url).includes("/rut-stag/"));
  assert.equal(new URLSearchParams(init.body).get("username"),issuedUsername);
  return new Response(JSON.stringify({access_token:"synthetic-access",refresh_token:"synthetic-refresh",expires_in:300,refresh_expires_in:36000,token_type:"bearer"}),{status:200});
}});
await issuedClient.authenticate(); assert.equal(tokenRequests,1); assert.equal(issuedClient.isAuthenticated,true);
const metadata={clave:SIMPLE_INVOICE.clave,fecha:SIMPLE_INVOICE.fechaEmision,emisor:{tipoIdentificacion:"02",numeroIdentificacion:"003101234567",nombre:"Packed synthetic issuer"},receptor:{tipoIdentificacion:"01",numeroIdentificacion:"001230456",nombre:"Packed synthetic receiver"},notasCredito:[]};
let historyFetches=0,historyAuth=0;
const historyClient=new HttpClient({envConfig:{name:"Synthetic",apiBaseUrl:"https://history.example.test/v1",idpTokenUrl:"https://history.example.test/token",clientId:"synthetic"},tokenManager:{getAccessToken:async()=>{historyAuth++;return "synthetic"}},fetchFn:async(url)=>{historyFetches++;return new Response(JSON.stringify(String(url).includes("?offset=")?[metadata]:metadata),{status:String(url).includes("?offset=")?206:200,headers:{"Content-Type":"application/json","Accept-Range":"resource 50","Content-Range":"0-10/100"}})},rateLimiterOptions:false,retryOptions:{maxRetries:0}});
const historyPage=await listComprobantes(historyClient,{limit:10,emisor:"02003101234567",receptor:"01001230456"});
assert.deepEqual(historyPage.comprobantes,[metadata]);assert.deepEqual(historyPage.pagination,{httpStatus:206,acceptRange:"resource 50",contentRange:"0-10/100"});
assert.equal(historyPage.totalRegistros,undefined);assert.equal(historyPage.comprobantes[0].estado,undefined);assert.equal(historyPage.comprobantes[0].comprobanteXml,undefined);
assert.deepEqual(await getComprobante(historyClient,SIMPLE_INVOICE.clave),metadata);
const fetchesBeforeReconcile=historyFetches;await assert.rejects(reconcileByClave(historyClient,"../recepcion/anything"));assert.equal(historyFetches,fetchesBeforeReconcile);
{const sdk=await import("@dojocoding/hacienda-sdk");const {mkdtemp:mkd,rm:rmd}=await import("node:fs/promises");const {tmpdir:tmp}=await import("node:os");const {join:pj}=await import("node:path");
const idDir=await mkd(pj(tmp(),"packed-identity-"));try{const identityStore=sdk.createDefaultSubmissionIdentityStore(idDir);assert.ok(identityStore instanceof sdk.FileSubmissionIdentityStore);
let posts=0;const idClient=new HttpClient({envConfig:{name:"Synthetic",apiBaseUrl:"https://identity.example.test/v1",idpTokenUrl:"https://identity.example.test/token",clientId:"synthetic"},tokenManager:{getAccessToken:async()=>"synthetic"},fetchFn:async(_u,init)=>{if(init.method==="POST"){posts++;return new Response(null,{status:202})}return new Response("",{status:400,headers:{"X-Error-Cause":"El comprobante no ha sido recibido."}})},rateLimiterOptions:false,retryOptions:{maxRetries:0}});
const idRequest=(xml)=>({clave:SIMPLE_INVOICE.clave,fecha:SIMPLE_INVOICE.fechaEmision,emisor:{tipoIdentificacion:"02",numeroIdentificacion:"3101234567"},comprobanteXml:Buffer.from(xml).toString("base64")});
assert.equal((await sdk.submitDocument(idClient,idRequest("<a/>"),{identityStore})).status,202);
await assert.rejects(sdk.submitDocument(idClient,idRequest("<b/>"),{identityStore,retrySameBytes:true}),(e)=>e instanceof sdk.SubmissionIdentityError&&e instanceof ValidationError&&e.reason==="DIFFERENT_BYTES");
await assert.rejects(sdk.submitDocument(idClient,idRequest("<a/>"),{identityStore}),(e)=>e instanceof sdk.SubmissionIdentityError&&e.reason==="ALREADY_ATTEMPTED");
assert.equal(posts,1);
const notFound=await reconcileByClave(idClient,SIMPLE_INVOICE.clave);assert.equal(notFound.kind,"not_found");assert.equal(notFound.conclusive,false);assert.equal(notFound.httpStatus,400);assert.equal(notFound.evidence,"x_error_cause_not_received");assert.ok(!Number.isNaN(Date.parse(notFound.observedAt)));
assert.equal((await sdk.submitDocument(idClient,idRequest("<a/>"),{identityStore,retrySameBytes:true})).status,202);assert.equal(posts,2);
assert.equal(sdk.signedXmlSha256(Buffer.from("<a/>").toString("base64")).length,64);assert.equal(typeof sdk.guardSubmissionIdentity,"function");
}finally{await rmd(idDir,{recursive:true,force:true})}}
{let seen;const ok=await fetchWithTimeout("https://timeout.example.test/",{},{timeoutMs:1000,fetchFn:async(_u,init)=>{seen=init;return new Response("ok")}});assert.equal(await ok.text(),"ok");assert.equal(seen.redirect,"error");await assert.rejects(fetchWithTimeout("https://timeout.example.test/",{},{timeoutMs:10,fetchFn:()=>new Promise(()=>{})}),(e)=>e.name==="TimeoutError");await assert.rejects(fetchWithTimeout("https://timeout.example.test/",{},{timeoutMs:0}),RangeError);}
{const scope={tenantId:"t1",environment:"sandbox",issuer:{idType:"02",idNumber:"3101234567"}};assert.deepEqual(ScopeSchema.parse(scope),scope);assert.equal(ScopeSchema.safeParse({...scope,issuer:{idType:"99",idNumber:"3101234567"}}).success,false);assert.notEqual(fingerprintScope(scope),fingerprintScope({...scope,tenantId:"t2"}));assert.equal(AuthErrorCode.SCOPE_IDENTITY_MISMATCH,"SCOPE_IDENTITY_MISMATCH");}
{const profile={environment:"production",cedula_type:"02",cedula:"3101234567",p12_path:""};assert.equal(ProfileSchema.parse({...profile,provider_id:"310ABC1234"}).provider_id,"310ABC1234");assert.equal(ProfileSchema.parse(profile).provider_id,undefined);assert.equal(ProfileSchema.safeParse({...profile,provider_id:"3101-234567"}).success,false);}
const callbackClave=SIMPLE_INVOICE.clave;assert.deepEqual(validateCallbackPayload(JSON.stringify({clave:callbackClave,fecha:"2026-01-01T00:00:00-06:00","ind-estado":"recibido"})),{clave:callbackClave,fecha:"2026-01-01T00:00:00-06:00","ind-estado":"recibido"});assert.equal(CallbackEnvelopeSchema.safeParse({clave:callbackClave,fecha:"x",indEstado:"recibido"}).success,false);assert.throws(()=>validateCallbackPayload("{bad"),ValidationError);assert.equal((await parseCallbackPayload({clave:callbackClave,fecha:"x","ind-estado":"procesando"})).status,"procesando");await assert.rejects(parseCallbackPayload({clave:callbackClave,fecha:"x","ind-estado":"aceptado","respuesta-xml":Buffer.from("<MensajeHacienda/>").toString("base64")}),ValidationError);
const beforeInvalid=[historyAuth,historyFetches];await assert.rejects(listComprobantes(historyClient,{fechaEmisionDesde:"2026-01-01"}));await assert.rejects(getComprobante(historyClient,"../recepcion/anything"));await assert.rejects(listComprobantes(historyClient,{}, {signal:AbortSignal.abort()}));assert.deepEqual([historyAuth,historyFetches],beforeInvalid);
const xml=buildFacturaXml(SIMPLE_INVOICE);
{const {buildSubmissionRequest}=await import("@dojocoding/hacienda-sdk");const request=buildSubmissionRequest(xml,{clave:SIMPLE_INVOICE.clave});assert.equal(request.fecha,SIMPLE_INVOICE.fechaEmision);assert.deepEqual(request.emisor,{tipoIdentificacion:SIMPLE_INVOICE.emisor.identificacion.tipo,numeroIdentificacion:SIMPLE_INVOICE.emisor.identificacion.numero});assert.equal(Buffer.from(request.comprobanteXml,"base64").toString("utf8"),xml);assert.throws(()=>buildSubmissionRequest(xml.replace(/FacturaElectronica/g,"MensajeReceptor")),(e)=>e instanceof ValidationError&&/NumeroConsecutivoReceptor/.test(e.message));}
const exact={caseCode:"FE-domestic-ordinary-iva13-v1",clave:SIMPLE_INVOICE.clave,proveedorSistemas:SIMPLE_INVOICE.proveedorSistemas,codigoActividadEmisor:SIMPLE_INVOICE.codigoActividadEmisor,numeroConsecutivo:SIMPLE_INVOICE.numeroConsecutivo,fechaEmision:SIMPLE_INVOICE.fechaEmision,emisor:SIMPLE_INVOICE.emisor,receptor:SIMPLE_INVOICE.receptor,condicionVenta:"01",detalleServicio:[{numeroLinea:1,codigoCabys:"8310100000000",cantidad:"1",unidadMedida:"Sp",detalle:"Packed exact decimal fixture",precioUnitario:"8849557522123.89380",esServicio:true,impuesto:[{codigo:"01",codigoTarifaIVA:"08",tarifa:"13"}]}],codigoTipoMoneda:{codigoMoneda:"USD",tipoCambio:"513.12345"},medioPago:[{tipoMedioPago:"01",totalMedioPago:"9999999999999.99999"}]};
const exactRoundtrip=JSON.parse(JSON.stringify(exact));
const exactResult=calculateExactFe(exactRoundtrip),exactXml=buildExactFacturaXml(exactRoundtrip);
assert.equal(exactResult.resumenFactura.totalComprobante,"9999999999999.99999");
assert.ok(exactXml.includes("<TotalComprobante>9999999999999.99999</TotalComprobante>"));
assert.ok((await validateDocumentXml(exactXml)).valid);
assert.equal(buildExactFacturaXml(JSON.parse(JSON.stringify(exact))),exactXml);
assert.throws(()=>buildExactFacturaXml({...exact,resumenFactura:{totalComprobante:"0"}}));
const {caseCode:_decimalCase,...decimalFacts}=exact;
const decimalSource={...decimalFacts,tipoDocumento:"01"};
const decimalParsed=DecimalDocumentInputSchema.parse(JSON.parse(JSON.stringify(decimalSource)));
const decimalResult=calculateDecimalDocument(decimalParsed);
assert.equal(decimalResult.resumenFactura.totalComprobante,"9999999999999.99999");
assert.deepEqual(DecimalDocumentCalculatedSchema.parse(JSON.parse(JSON.stringify(decimalResult))),decimalResult);
const decimalXml=buildDecimalDocumentXml(decimalParsed);
assert.ok(decimalXml.includes("<TotalComprobante>9999999999999.99999</TotalComprobante>"));
assert.ok((await validateDocumentXml(decimalXml)).valid);
assert.equal(buildDecimalFacturaXml(decimalParsed),decimalXml);
const decimalLine=calculateDecimalLineItemTotals(decimalParsed.detalleServicio[0]);
{const sdkPackage=await import("@dojocoding/hacienda-sdk");const legacyLine={numeroLinea:1,codigoCabys:"2111100000000",cantidad:0.999,unidadMedida:"Kg",detalle:"Producto fraccionado",precioUnitario:1802.455,impuesto:[{codigo:"01",codigoTarifaIVA:"08",tarifa:13}]};assert.equal(sdkPackage.DEFAULT_LEGACY_ROUNDING_MODE,"legacy-tofixed");assert.deepEqual([...sdkPackage.LEGACY_ROUNDING_MODES],["legacy-tofixed","half-up"]);assert.equal(sdkPackage.round5(20.203515),20.20351);assert.equal(sdkPackage.round5HalfUp(20.203515),20.20352);assert.ok(Number.isNaN(sdkPackage.round5(Number.NaN)));assert.throws(()=>sdkPackage.round5HalfUp(Number.NaN),sharedPackage.MonetaryValueError);assert.equal(sdkPackage.calculateLineItemTotals(legacyLine).montoTotal,1800.65254);assert.equal(sdkPackage.createLegacyCalculator().calculateLineItemTotals(legacyLine).montoTotal,1800.65254);assert.equal(sdkPackage.createLegacyCalculator({roundingMode:"half-up"}).calculateLineItemTotals(legacyLine).montoTotal,1800.65255);assert.throws(()=>sdkPackage.createLegacyCalculator({roundingMode:"half-even"}),TypeError);}
assert.equal(decimalLine.montoTotalLinea,"9999999999999.99999");
assert.equal(calculateDecimalInvoiceSummary([decimalLine],decimalParsed.codigoTipoMoneda).totalComprobante,"9999999999999.99999");
assert.throws(()=>buildDecimalDocumentXml({...decimalSource,detalleServicio:[{...decimalSource.detalleServicio[0],precioUnitario:8849557522123.89}]}));
assert.equal(DecimalDocumentInputSchema.safeParse({...decimalSource,detalleServicio:[{...decimalSource.detalleServicio[0],precioUnitario:1}]}).success,false);
assert.equal(DecimalMoneySchema.safeParse(1).success,false);
assert.equal(DecimalExoneratedRateSchema.safeParse("12.345").success,false);assert.equal(DecimalExoneratedRateSchema.parse("100"),"100");
assert.equal(DecimalSpecificPercentageSchema.safeParse("100").success,false);assert.equal(DecimalSpecificPercentageSchema.parse("99.99"),"99.99");
assert.equal(DecimalTaxInputSchema.safeParse({codigo:"01",codigoTarifaIVA:"08",tarifa:"12"}).success,false);
for(const condition of ["02","10"]){
 for(const days of [undefined,"0","00000","100000"]){const credit={...exact,condicionVenta:condition,...(days===undefined?{}:{plazoCredito:days})};assert.equal(ExactFeInputSchema.safeParse(credit).success,false);assert.throws(()=>buildExactFacturaXml(credit));}
 for(const days of ["1","00030","99999"]){const credit={...exact,condicionVenta:condition,plazoCredito:days};assert.equal(ExactFeInputSchema.parse(credit).plazoCredito,days);assert.ok(buildExactFacturaXml(credit).includes("<PlazoCredito>"+days+"</PlazoCredito>"));}
}
for(const condition of ["09","11","13"]){const source={...exact,condicionVenta:condition};assert.equal(ExactFeInputSchema.safeParse(source).success,false);assert.throws(()=>calculateExactFe(source));assert.throws(()=>buildExactFacturaXml(source));if(condition==="13")assert.equal(calculateRetainedExactFe(RetainedExactFeInputSchema.parse(source)).resumenFactura.totalComprobante,"9999999999999.99999");else assert.equal(RetainedExactFeInputSchema.safeParse(source).success,false);}
for(const historical of [{...exact,condicionVenta:"02",plazoCredito:"00000"},{...exact,condicionVenta:"10"}]){const retained=RetainedExactFeInputSchema.parse(historical);assert.equal(calculateRetainedExactFe(retained).resumenFactura.totalComprobante,"9999999999999.99999");assert.throws(()=>buildExactFacturaXml(retained));}
for(const [party,field,bad] of [["emisor","nombre","abcd"],["receptor","nombre","ab"],["emisor","nombreComercial",""],["receptor","nombreComercial","ab"]]){
 const historical={...exact,[party]:{...exact[party],[field]:bad}};
 assert.equal(ExactFeInputSchema.safeParse(historical).success,false);assert.throws(()=>buildExactFacturaXml(historical));
 assert.equal(calculateRetainedExactFe(RetainedExactFeInputSchema.parse(historical)).resumenFactura.totalComprobante,"9999999999999.99999");
}
for(const zero of ["0","0.00000"]){
 assert.equal(ExactFePaymentSchema.safeParse({tipoMedioPago:"01",totalMedioPago:zero}).success,false);
 const historical={...exact,medioPago:[{tipoMedioPago:"01",totalMedioPago:zero},{tipoMedioPago:"04",totalMedioPago:"9999999999999.99999"}]};
 assert.equal(ExactFeInputSchema.safeParse(historical).success,false);assert.throws(()=>calculateExactFe(historical));
 const result=calculateRetainedExactFe(RetainedExactFeInputSchema.parse(historical));
 assert.equal(result.resumenFactura.medioPago[0].totalMedioPago,"0.00000");assert.deepEqual(ExactFeCalculatedSchema.parse(result),result);
}
const retainedRead=calculateRetainedExactFe(RetainedExactFeInputSchema.parse(exact));assert.deepEqual(RetainedExactFeCalculatedSchema.parse(retainedRead),retainedRead);
{const {medioPago:_omitted,...unpaid}=exact;assert.equal(ExactFeInputSchema.safeParse(unpaid).success,false);
 for(const condition of ["02","08","10"]){const exempt={...unpaid,condicionVenta:condition,...(condition==="08"?{}:{plazoCredito:"30"})};const exemptResult=calculateExactFe(exempt);assert.equal(exemptResult.resumenFactura.medioPago,undefined);assert.deepEqual(ExactFeCalculatedSchema.parse(exemptResult),exemptResult);assert.equal(RetainedExactFeCalculatedSchema.safeParse(exemptResult).success,false);const exemptXml=buildExactFacturaXml(exempt);assert.ok(!exemptXml.includes("<MedioPago>"));assert.ok((await validateDocumentXml(exemptXml)).valid);}}
{const tenTen=[{codigoDescuento:"07",porcentaje:"10"},{codigoDescuento:"07",porcentaje:"10"}];const cascade={...exact,detalleServicio:[{...exact.detalleServicio[0],cantidad:"1",precioUnitario:"100",descuento:tenTen}],medioPago:[{tipoMedioPago:"01",totalMedioPago:"91.53"}]};
 const current=calculateExactFe(cascade);assert.deepEqual(current.detalleServicio[0].descuento.map((d)=>d.montoDescuento),["10.00000","9.00000"]);assert.equal(current.resumenFactura.totalComprobante,"91.53000");
 const frozen=calculateRetainedExactFe(RetainedExactFeInputSchema.parse({...cascade,medioPago:[{tipoMedioPago:"01",totalMedioPago:"90.4"}]}));assert.deepEqual(frozen.detalleServicio[0].descuento.map((d)=>d.montoDescuento),["10.00000","10.00000"]);assert.equal(frozen.resumenFactura.totalComprobante,"90.40000");}
for(const internal of ["paymentOptionalFor","requirePaymentPresence","refineExactFeStructure","RetainedExactFePaymentSchema","ExactFeStructureSchema"])assert.equal(internal in sharedPackage,false);
const teClave=exact.clave.slice(0,29)+"04"+exact.clave.slice(31);
const {receptor:teReceiver,...teFacts}=exact;
const exactTe={...teFacts,caseCode:"TE-domestic-ordinary-iva13-v1",clave:teClave,numeroConsecutivo:teClave.slice(21,41)};
const teXml=buildExactTiqueteXml(ExactTeInputSchema.parse(JSON.parse(JSON.stringify(exactTe))));
assert.equal(calculateExactTe(exactTe).resumenFactura.totalComprobante,"9999999999999.99999");
assert.ok(teXml.includes("<TiqueteElectronico "));assert.ok(!teXml.includes("<Receptor>"));assert.ok(!teXml.includes("CodigoActividadReceptor"));
assert.ok((await validateDocumentXml(teXml)).valid);assert.equal(buildExactTiqueteXml(exactTe),teXml);
assert.throws(()=>buildExactTiqueteXml({...exactTe,medioPago:[{tipoMedioPago:"01",totalMedioPago:"0"},{tipoMedioPago:"04",totalMedioPago:"9999999999999.99999"}]}));
assert.ok(buildExactTiqueteXml({...exactTe,receptor:{nombre:"Actual named consumer"}}).includes("<Receptor>"));
assert.ok((await validateDocumentXml(buildExactTiqueteXml({...exactTe,receptor:teReceiver}))).valid);
assert.throws(()=>buildExactTiqueteXml({...exactTe,codigoActividadReceptor:"620100"}));
assert.throws(()=>buildExactTiqueteXml({...exactTe,condicionVenta:"12"}));
const fecClave=exact.clave.slice(0,9)+teReceiver.identificacion.numero.padStart(12,"0")+exact.clave.slice(21,29)+"08"+exact.clave.slice(31);
const exactFec={caseCode:"FEC-domestic-ordinary-iva13-v1",clave:fecClave,numeroConsecutivo:fecClave.slice(21,41),fechaEmision:exact.fechaEmision,proveedorSistemas:exact.proveedorSistemas,codigoActividadReceptor:"620100",emisor:exact.emisor,receptor:{...teReceiver,ubicacion:exact.emisor.ubicacion},condicionVenta:"01",detalleServicio:exact.detalleServicio,codigoTipoMoneda:exact.codigoTipoMoneda,medioPago:exact.medioPago,informacionReferencia:[{tipoDoc:"99",tipoDocOtros:"Actual synthetic supplier receipt",numero:"PACKED-RECEIPT-1",fechaEmision:exact.fechaEmision,codigo:"04",razon:"Actual synthetic source evidence"}]};
const fecXml=buildExactFacturaCompraXml(ExactFecInputSchema.parse(JSON.parse(JSON.stringify(exactFec))));
assert.equal(calculateExactFec(exactFec).resumenFactura.totalComprobante,"9999999999999.99999");assert.ok(fecXml.includes("<FacturaElectronicaCompra "));assert.ok(!fecXml.includes("ImpuestoAsumidoEmisorFabrica"));assert.ok((await validateDocumentXml(fecXml)).valid);assert.equal(buildExactFacturaCompraXml(exactFec),fecXml);assert.throws(()=>buildExactFacturaCompraXml({...exactFec,informacionReferencia:[]}));assert.throws(()=>buildExactFacturaCompraXml({...exactFec,condicionVenta:"13"}));
const usedPersonal={...exactFec,caseCode:"FEC-used-personal-goods-non-subject-v1",emisor:{nombre:"Actual synthetic personal seller",identificacion:{tipo:"06",numero:"PERSONAL123"}},condicionVenta:"13",detalleServicio:exactFec.detalleServicio.map(l=>({...l,codigoCabys:"4321000000000",unidadMedida:"Unid",esServicio:false,impuesto:[{codigo:"01",codigoTarifaIVA:"11",tarifa:"0"}]})),medioPago:[{tipoMedioPago:"04",totalMedioPago:"8849557522123.89380"}]};
const usedPersonalParsed=ExactFecUsedPersonalGoodsNonSubjectInputSchema.parse(JSON.parse(JSON.stringify(usedPersonal)));
const usedPersonalXml=buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml(usedPersonalParsed);
assert.equal(calculateExactFecUsedPersonalGoodsNonSubject(usedPersonalParsed).resumenFactura.totalNoSujeto,"8849557522123.89380");assert.ok(usedPersonalXml.includes("<CondicionVenta>13</CondicionVenta>"));assert.ok(usedPersonalXml.includes("<TotalMercNoSujeta>8849557522123.89380</TotalMercNoSujeta>"));assert.ok(!usedPersonalXml.includes("<TotalGravado>"));assert.ok((await validateDocumentXml(usedPersonalXml)).valid);assert.throws(()=>buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml({...usedPersonal,eligible:true}));assert.throws(()=>buildExactFacturaCompraXml(usedPersonal));
const foreignService={...exactFec,caseCode:"FEC-foreign-service-ordinary-iva13-v1",emisor:{nombre:"Actual synthetic foreign supplier",identificacion:{tipo:"05",numero:"FOREIGN12345"},otrasSenasExtranjero:"Actual synthetic foreign supplier address"},informacionReferencia:[{tipoDoc:"16",numero:"PACKED-FOREIGN-001",fechaEmision:exact.fechaEmision,codigo:"11",razon:"Actual synthetic foreign service evidence"}]};
const foreignXml=buildExactFacturaCompraForeignServiceIva13Xml(ExactFecForeignServiceIva13InputSchema.parse(JSON.parse(JSON.stringify(foreignService))));
assert.equal(calculateExactFecForeignServiceIva13(foreignService).resumenFactura.totalComprobante,"9999999999999.99999");assert.ok(foreignXml.includes("<OtrasSenasExtranjero>"));assert.ok(foreignXml.includes("<TipoDocIR>16</TipoDocIR>"));assert.ok(foreignXml.includes("<Codigo>11</Codigo>"));assert.ok((await validateDocumentXml(foreignXml)).valid);assert.equal(buildExactFacturaCompraForeignServiceIva13Xml(foreignService),foreignXml);assert.throws(()=>buildExactFacturaCompraXml(foreignService));assert.throws(()=>buildExactFacturaCompraForeignServiceIva13Xml({...foreignService,condicionVenta:"13"}));
const ncClave=exact.clave.slice(0,29)+"03"+exact.clave.slice(31);
const exactNc={caseCode:"NC-domestic-ordinary-fe-total-iva13-v1",original:exact,clave:ncClave,numeroConsecutivo:ncClave.slice(21,41),fechaEmision:exact.fechaEmision,informacionReferencia:[{tipoDoc:"01",numero:exact.clave,fechaEmision:exact.fechaEmision,codigo:"01",razon:"Packed synthetic full credit"}]};
const ndClave=exact.clave.slice(0,29)+"02"+exact.clave.slice(31);
const exactNd={caseCode:"ND-domestic-ordinary-fe-increment-iva13-v1",original:exact,clave:ndClave,numeroConsecutivo:ndClave.slice(21,41),fechaEmision:exact.fechaEmision,adjustments:[{originalLineNumber:1,line:{...exact.detalleServicio[0],precioUnitario:"10.00001"}}],medioPago:[{tipoMedioPago:"01",totalMedioPago:"11.30001"}],informacionReferencia:[{tipoDoc:"01",numero:exact.clave,fechaEmision:exact.fechaEmision,codigo:"02",razon:"Packed synthetic positive increment"}]};
const ndXml=buildExactNotaDebitoXml(ExactNdInputSchema.parse(JSON.parse(JSON.stringify(exactNd))));
assert.equal(calculateExactNd(exactNd).resumenFactura.totalComprobante,"11.30001");assert.ok(ndXml.includes("<NotaDebitoElectronica "));assert.ok(ndXml.includes("<Codigo>02</Codigo>"));assert.ok((await validateDocumentXml(ndXml)).valid);assert.equal(buildExactNotaDebitoXml(exactNd),ndXml);
assert.throws(()=>buildExactNotaDebitoXml({...exactNd,total:"1"}));assert.throws(()=>buildExactNotaDebitoXml({...exactNd,informacionReferencia:[{...exactNd.informacionReferencia[0],codigo:"01"}]}));
const partial={...exactNd,caseCode:"NC-domestic-ordinary-fe-partial-iva13-v1",clave:ncClave,numeroConsecutivo:ncClave.slice(21,41)};
const partialXml=buildExactNotaCreditoPartialXml(ExactNcPartialInputSchema.parse(JSON.parse(JSON.stringify(partial))));
assert.equal(calculateExactNcPartial(partial).resumenFactura.totalComprobante,"11.30001");assert.ok(partialXml.includes("<NotaCreditoElectronica "));assert.ok(partialXml.includes("<Codigo>02</Codigo>"));assert.ok((await validateDocumentXml(partialXml)).valid);assert.equal(buildExactNotaCreditoPartialXml(partial),partialXml);assert.throws(()=>buildExactNotaCreditoPartialXml({...partial,remainingCredit:"11.30001"}));
const recipient={caseCode:"MR-domestic-ordinary-fe-iva13-v1",original:exact,fechaEmisionDoc:exact.fechaEmision,numeroConsecutivoReceptor:"00100001050000000001",mensaje:"1"};
const recipientXml=buildExactMensajeReceptorXml(ExactRecipientMessageInputSchema.parse(JSON.parse(JSON.stringify(recipient))));
assert.ok(recipientXml.includes("<TotalFactura>9999999999999.99999</TotalFactura>"));assert.ok(recipientXml.includes("<Clave>"+exact.clave+"</Clave>"));assert.ok((await validateDocumentXml(recipientXml)).valid);assert.throws(()=>buildExactMensajeReceptorXml({...recipient,totalFactura:"1"}));
const replacementClave=exact.clave.slice(0,31)+"0000000009"+exact.clave.slice(41);
const replacement={caseCode:"FE-domestic-ordinary-rejected-replacement-iva13-v1",replacement:{...exact,clave:replacementClave,numeroConsecutivo:replacementClave.slice(21,41)},rejected:{clave:exact.clave,fechaEmision:exact.fechaEmision},informacionReferencia:[{tipoDoc:"10",numero:exact.clave,fechaEmision:exact.fechaEmision,codigo:"16",razon:"Packed actual rejected reference"}]};
const replacementXml=buildExactFacturaReplacementXml(ExactFeReplacementInputSchema.parse(JSON.parse(JSON.stringify(replacement))));
assert.equal(calculateExactFeReplacement(replacement).resumenFactura.totalComprobante,"9999999999999.99999");assert.ok(replacementXml.includes("<TipoDocIR>10</TipoDocIR>"));assert.ok(replacementXml.includes("<Codigo>16</Codigo>"));assert.ok((await validateDocumentXml(replacementXml)).valid);assert.equal(buildExactFacturaReplacementXml(replacement),replacementXml);assert.throws(()=>buildExactFacturaReplacementXml({...replacement,rejected:{...replacement.rejected,accepted:false}}));
const ncXml=buildExactNotaCreditoTotalXml(JSON.parse(JSON.stringify(exactNc)));
assert.equal(calculateExactNcTotal(exactNc).resumenFactura.totalComprobante,"9999999999999.99999");
assert.ok(ncXml.includes("<TipoDocIR>01</TipoDocIR>"));assert.ok(ncXml.includes("<Numero>"+exact.clave+"</Numero>"));
assert.ok((await validateDocumentXml(ncXml)).valid);
assert.equal(buildExactNotaCreditoTotalXml(exactNc),ncXml);
assert.throws(()=>buildExactNotaCreditoTotalXml({...exactNc,total:"1"}));
assert.throws(()=>buildExactNotaCreditoTotalXml({...exactNc,informacionReferencia:[{...exactNc.informacionReferencia[0],razon:"ab"}]}));
assert.throws(()=>buildExactNotaCreditoTotalXml({...exactNc,original:{...exactNc.original,condicionVenta:"12"}}));
const preciseOriginalAt=exact.fechaEmision.replace(/(\\d{2}:\\d{2}:\\d{2})(?=Z|[+-])/,'$1.0009');
assert.ok(preciseOriginalAt.includes('.0009'));
const preciseNcAt=preciseOriginalAt.replace('.0009','.0001');
const earlierNc={...exactNc,fechaEmision:preciseNcAt,original:{...exact,fechaEmision:preciseOriginalAt},informacionReferencia:[{...exactNc.informacionReferencia[0],fechaEmision:preciseOriginalAt}]};
assert.throws(()=>calculateExactNcTotal(earlierNc));assert.throws(()=>buildExactNotaCreditoTotalXml(earlierNc));

assert.ok(XADES_POLICY_URI.includes("/xml-schemas/"));
assert.equal(XADES_POLICY_HASH,"DWxin1xWOeI8OuWQXazh4VjLWAaCLAA954em7DMh0h8=");
assert.equal(XADES_POLICY_HASH_ALGORITHM,"http://www.w3.org/2001/04/xmlenc#sha256");
assert.equal(ExonerationTypeSchema.safeParse("12").success,false);
assert.ok(UNITS_OF_MEASURE.includes("Ω"));
execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout","synthetic.key","-out","synthetic.crt","-days","1","-subj","/CN=Offline packed consumer","-addext","basicConstraints=critical,CA:FALSE"],{stdio:"pipe",timeout:15000});
execFileSync("openssl",["pkcs12","-export","-legacy","-inkey","synthetic.key","-in","synthetic.crt","-out","synthetic.p12","-passout","pass:synthetic"],{stdio:"pipe",timeout:15000});
const signed=await signXml(xml,await readFile("synthetic.p12"),"synthetic");
const signedNc=await signXml(ncXml,await readFile("synthetic.p12"),"synthetic");
const ownVerification=await verifySignedDocumentXml(signed,{trustedSignerCertificates:[await readFile("synthetic.crt","utf8")]});
assert.equal(ownVerification.valid,true,JSON.stringify(ownVerification.errors));
const legacyXml=buildFacturaXml(SIMPLE_INVOICE);
assert.equal(buildFacturaXml(parseDocumentXml(legacyXml).document),legacyXml);
assert.throws(()=>parseDocumentXml(legacyXml.replace('xmlns="','xmlns="urn:attacker:')));

const ncValidation=await validateDocumentXml(signedNc,{requireSignature:true});assert.ok(ncValidation.valid&&ncValidation.hasSignature);
assert.ok(signed.includes(XADES_POLICY_URI));
assert.ok(signed.includes(XADES_POLICY_HASH));
assert.ok(signed.includes(XADES_POLICY_HASH_ALGORITHM));
const responseClave="50617102600310123456700100001010000000001112345678";
const responseXml='<MensajeHacienda xmlns="https://cdn.comprobanteselectronicos.go.cr/xml-schemas/v4.4/mensajeHacienda"><Clave>'+responseClave+'</Clave><NombreEmisor>Synthetic</NombreEmisor><TipoIdentificacionEmisor>02</TipoIdentificacionEmisor><NumeroCedulaEmisor>3101234567</NumeroCedulaEmisor><Mensaje>1</Mensaje><EstadoMensaje>Aceptado</EstadoMensaje><DetalleMensaje>Synthetic only</DetalleMensaje><TotalFactura>9999999999999.99999</TotalFactura></MensajeHacienda>';
const signedResponse=await signXml(responseXml,await readFile("synthetic.p12"),"synthetic");
const responseOptions={expectedClave:responseClave,expectedIssuer:{type:"02",number:"3101234567"},expectedReceiver:null,expectedTotal:"9999999999999.99999",trustedSignerCertificates:[await readFile("synthetic.crt","utf8")]};
const verifiedResponse=await verifyHaciendaResponseXml(signedResponse,responseOptions);
assert.equal(verifiedResponse.valid,true); assert.equal(verifiedResponse.status,"accepted"); assert.equal(verifiedResponse.total,"9999999999999.99999");
await assert.rejects(verifyHaciendaResponseXml(signedResponse.replace("Synthetic only","Tampered"),responseOptions),error=>error instanceof ResponseVerificationError && error.reason==="invalid-signature");

const result=await validateDocumentXml(xml); assert.equal(result.valid,true,JSON.stringify(result.issues));
const example="./node_modules/@dojocoding/hacienda-sdk/examples/sandbox.mjs";
execFileSync(process.execPath,[example,"prepare","./node_modules/@dojocoding/hacienda-sdk/examples/order.json","./example-run"],{timeout:15000});
const prepared=JSON.parse(await readFile("./example-run/invoice.json","utf8"));
assert.equal(prepared.resumenFactura.totalComprobante,113000);
assert.deepEqual(prepared.resumenFactura.medioPago,[{tipoMedioPago:"01",totalMedioPago:113000}]);
await createServer().close();
await writeFile("invoice.json",JSON.stringify(SIMPLE_INVOICE)); await writeFile("invoice.xml",xml);
const cli="./node_modules/@dojocoding/hacienda-cli/dist/index.js";
const cliManifest=JSON.parse(await readFile("./node_modules/@dojocoding/hacienda-cli/package.json","utf8"));
assert.equal(execFileSync(process.execPath,[cli,"--version"],{encoding:"utf8",timeout:15000}).trim(),cliManifest.version);
for (const file of ["invoice.json","invoice.xml"]) {
  const output=execFileSync(process.execPath,[cli,"validate",file,"--json"],{encoding:"utf8",timeout:15000});
  assert.equal(JSON.parse(output).valid,true);
}
execFileSync(process.execPath,[cli,"submit","invoice.json","--dry-run","--json"],{timeout:15000});
{const support=JSON.parse(execFileSync(process.execPath,[cli,"support","--json"],{encoding:"utf8",timeout:15000}));assert.equal(support.families.find(row=>row.family==="REP").submit,"refused");assert.equal(support.families.find(row=>row.family==="MR").submit,"unverified");}
const invalidHistory=spawnSync(process.execPath,[cli,"list","--fechaDesde","2026-01-01","--json"],{encoding:"utf8",timeout:15000});
assert.equal(invalidHistory.status,1);assert.match(JSON.parse(invalidHistory.stdout).error,/Unsupported history option/);
const transport=new StdioClientTransport({command:process.execPath,args:["./node_modules/@dojocoding/hacienda-mcp/dist/cli.js"],stderr:"pipe"});
let stderr=""; transport.stderr.on("data",chunk=>{stderr+=chunk;});
const client=new Client({name:"packed-package-test",version:"1.0.0"});
const timer=setTimeout(()=>{ console.error("MCP initialization timed out",stderr); process.exit(1); },15000);
try {
  await client.connect(transport);
  const mcpManifest=JSON.parse(await readFile("./node_modules/@dojocoding/hacienda-mcp/package.json","utf8"));
  assert.equal(client.getServerVersion().version,mcpManifest.version);
  const tools=await client.listTools(); assert.equal(tools.tools.length,7);
  const historyTool=tools.tools.find(tool=>tool.name==="list_documents");assert.equal(historyTool.inputSchema.additionalProperties,false);assert.ok(historyTool.inputSchema.properties.emisor);assert.equal(historyTool.inputSchema.properties.fechaDesde,undefined);
  const invalidHistoryTool=await client.callTool({name:"list_documents",arguments:{fechaDesde:"2026-01-01"}});assert.equal(invalidHistoryTool.isError,true);assert.match(JSON.stringify(invalidHistoryTool.content),/Unrecognized|unrecognized/);
  const exactTool=tools.tools.find(tool=>tool.name==="create_invoice_exact");assert.equal(exactTool.inputSchema.additionalProperties,false);
  const exactToolArgs={proveedorSistemas:"3101234567",codigoActividadEmisor:"620100",emisor:{nombre:"Packed exact issuer",identificacion:{tipo:"02",numero:"3101234567"},ubicacion:{provincia:"1",canton:"01",distrito:"01",otrasSenas:"Packed synthetic address"},correoElectronico:"exact@example.test"},receptor:{nombre:"Packed exact receiver",identificacion:{tipo:"02",numero:"3109876543"},correoElectronico:"receiver@example.test"},lineItems:[{codigoCabys:"4321000000000",cantidad:"1",unidadMedida:"Sp",detalle:"Packed exact service",precioUnitario:100000,esServicio:true,impuesto:[{codigo:"01",codigoTarifaIVA:"08",tarifa:"13"}]}]};
  const numericExact=await client.callTool({name:"create_invoice_exact",arguments:exactToolArgs});assert.equal(numericExact.isError,true,JSON.stringify(numericExact.content));
  const unknownExact=await client.callTool({name:"create_invoice_exact",arguments:{...exactToolArgs,lineItems:[{...exactToolArgs.lineItems[0],precioUnitario:"100000"}],totalComprobante:"1"}});assert.equal(unknownExact.isError,true,JSON.stringify(unknownExact.content));

  const familyResource=JSON.parse((await client.readResource({uri:"hacienda://reference/family-support"})).contents[0].text);assert.equal(familyResource.families.find(row=>row.family==="REP").submit,"refused");
  const resource=await client.readResource({uri:"hacienda://schemas/factura"});
  const schema=JSON.parse(resource.contents[0].text);
  assert.deepEqual(schema.required,tools.tools.find(tool=>tool.name==="create_invoice").inputSchema.required);
  assert.ok(schema.required.includes("proveedorSistemas"));
} catch(error) { console.error(stderr); throw error; }
finally { clearTimeout(timer); await client.close(); }
console.log("Installed metadata, strict TypeScript examples, packaged sandbox preparation, ESM SDK, CLI validation/dry-run, and MCP stdio checks passed.");
`,
  );
  process.stdout.write(run(process.execPath, ["smoke.mjs"], consumer));
  await assertOptionalForgeAbsent(tarballs, stage);
  await assertCliSignsWithoutDirectForge(tarballs, stage, join(consumer, "invoice.xml"));
} finally {
  await rm(stage, { recursive: true, force: true });
}
