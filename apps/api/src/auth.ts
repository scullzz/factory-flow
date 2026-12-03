import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Post,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { Db, User, checkPassword, publicUser, passwordHash } from "./db";
import { LoginDto } from "./dto";
export interface AuthRequest extends Request {
  user: User;
  sessionId: string;
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const Roles = (...roles: string[]) => SetMetadata("roles", roles);
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private db: Db,
    private jwt: JwtService,
    private reflector: Reflector,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = req.headers.authorization?.split(" ") || [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException();
    try {
      const p = await this.jwt.verifyAsync(token);
      const session = (await this.db.one(
        "SELECT user_id FROM sessions WHERE id=$1 AND expires>$2",
        [p.sid, Date.now()],
      )) as { user_id: string } | undefined;
      const user = (await this.db.one(
        "SELECT * FROM users WHERE id=$1 AND active=1",
        [p.sub],
      )) as User | undefined;
      if (!user || session?.user_id !== user.id) throw new Error();
      req.user = user;
      req.sessionId = p.sid;
    } catch {
      throw new UnauthorizedException();
    }
    const roles = this.reflector.getAllAndOverride<string[]>("roles", [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (roles && !roles.includes(req.user.role)) throw new ForbiddenException();
    return true;
  }
}
@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  private dummy = passwordHash(randomBytes(32).toString("hex"));
  constructor(
    private db: Db,
    private jwt: JwtService,
  ) {}
  private cookie(res: Response, token: string, maxAge = 30 * 86400000) {
    res.cookie("factory_refresh", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/api/auth",
      maxAge,
    });
  }
  private origin(req: Request) {
    if (req.headers.origin && req.headers.origin !== process.env.APP_ORIGIN)
      throw new ForbiddenException("ORIGIN_NOT_ALLOWED");
  }
  private issue(user: User, sid: string) {
    return {
      accessToken: this.jwt.sign({ sub: user.id, sid }, { expiresIn: "15m" }),
      user: publicUser(user),
    };
  }
  @Post("login")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.origin(req);
    let user = (await this.db.one(
      "SELECT * FROM users WHERE lower(email)=lower($1)",
      [body.email.toLowerCase()],
    )) as User | undefined;
    const valid = checkPassword(body.password, user?.password || this.dummy);
    if (!user || !valid || !user.active)
      throw new UnauthorizedException("INVALID_CREDENTIALS");
    const token = randomBytes(48).toString("hex"),
      sid = randomUUID();
    await this.db.transaction(async () => {
      const current = await this.db.one<User>("SELECT * FROM users WHERE id=$1 AND active=1", [user!.id]);
      if (!current || current.password !== user!.password) throw new UnauthorizedException("INVALID_CREDENTIALS");
      user = current;
      await this.db.execute("DELETE FROM sessions WHERE expires<=$1", [
        Date.now(),
      ]);
      await this.db.execute("INSERT INTO sessions VALUES($1,$2,$3,$4,$5)", [
        sid,
        user.id,
        hash(token),
        Date.now() + 30 * 86400000,
        new Date().toISOString(),
      ]);
      await this.db.audit(user.id, "login", "session", sid, null, null);
    });
    this.cookie(res, token);
    return this.issue(user!, sid);
  }
  @Post("refresh")
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.origin(req);
    const token = req.cookies?.factory_refresh;
    if (typeof token !== "string") throw new UnauthorizedException();
    return this.db.transaction(async () => {
      const s = (await this.db.one(
        "SELECT * FROM sessions WHERE hash=$1 AND expires>$2",
        [hash(token), Date.now()],
      )) as { id: string; user_id: string; expires: number } | undefined;
      const user =
        s &&
        ((await this.db.one("SELECT * FROM users WHERE id=$1 AND active=1", [
          s.user_id,
        ])) as User | undefined);
      if (!s || !user) throw new UnauthorizedException();
      const next = randomBytes(48).toString("hex");
      await this.db.execute("UPDATE sessions SET hash=$1 WHERE id=$2", [
        hash(next),
        s.id,
      ]);
      this.cookie(res, next, s.expires - Date.now());
      return this.issue(user, s.id);
    });
  }
  @Post("logout")
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.origin(req);
    if (typeof req.cookies?.factory_refresh === "string")
      await this.db.execute("DELETE FROM sessions WHERE hash=$1", [
        hash(req.cookies.factory_refresh),
      ]);
    this.cookie(res, "", 0);
    return { ok: true };
  }
  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  me(@Req() req: AuthRequest) {
    return publicUser(req.user);
  }
  @Get("sessions")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  async sessions(@Req() req: AuthRequest) {
    return await this.db.all(
      "SELECT id,created_at,expires FROM sessions WHERE user_id=$1 AND expires>$2 ORDER BY created_at DESC",
      [req.user.id, Date.now()],
    );
  }
  @Post("logout-all")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  async logoutAll(
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.db.transaction(async () => {
      await this.db.execute("DELETE FROM sessions WHERE user_id=$1", [
        req.user.id,
      ]);
      await this.db.audit(
        req.user.id,
        "revoke_sessions",
        "user",
        req.user.id,
        null,
        null,
      );
    });
    this.cookie(res, "", 0);
    return { ok: true };
  }
}
