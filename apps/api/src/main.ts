import "reflect-metadata";
import "dotenv/config";
import { Module, ValidationPipe } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { Settlements, SettlementsController } from "./settlements";
import { Payroll, PayrollController } from "./payroll";
import { ReconciliationController } from "./reconciliation";
import { Db } from "./db";
import { AuthController, AuthGuard } from "./auth";
import { CustomerPricesController } from "./customer-prices";
import { Business, BusinessController } from "./business";
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  throw new Error(
    "Run npm run setup: JWT_SECRET must be at least 32 characters",
  );
if (!process.env.APP_ORIGIN) throw new Error("APP_ORIGIN is required");
@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
  ],
  controllers: [CustomerPricesController, AuthController, BusinessController, SettlementsController, PayrollController, ReconciliationController],
  providers: [
    Db,
    Business,
    Settlements,
    Payroll,
    AuthGuard,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
class AppModule {}
async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy:
        process.env.NODE_ENV === "production" ? undefined : false,
    }),
  );
  app.use(cookieParser());
  app.enableCors({ origin: process.env.APP_ORIGIN, credentials: true });
  app.setGlobalPrefix("api");
  app.use("/api", (_req: any, res: any, next: any) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("XO’JA API")
      .setDescription(
        "Closed factory accounting. Money: UZS. Quantities: product unit (t/kg/pcs). Bearer JWT + revocable sessions.",
      )
      .setVersion("1.0")
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup("api/docs", app, doc);
  const web = resolve(__dirname, "../../web/dist");
  if (existsSync(web)) {
    app.useStaticAssets(web);
    app
      .getHttpAdapter()
      .get("/", (_req: any, res: any) =>
        res.sendFile(resolve(web, "index.html")),
      );
  }
  app.enableShutdownHooks();
  await app.listen(
    Number(process.env.PORT || 3001),
    process.env.HOST || "127.0.0.1",
  );
}
void main();
