import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);

// 令牌本人的账号（见 SessionService 的 Session.account）；测试账户和旧版登录服务下没有
export const CurrentAccount = createParamDecorator((_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().account);

// 写账号语言用的凭据（见 Session.languageAccount）；旧版登录服务下没有
export const CurrentLanguageAccount = createParamDecorator((_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().languageAccount);

// 令牌本人的编号（见 Session.ownerId）；测试账户里和当前账户不是同一个
export const CurrentOwnerId = createParamDecorator((_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().ownerId);
