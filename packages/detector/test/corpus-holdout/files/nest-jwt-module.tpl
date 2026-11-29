@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET ?? '<<secret:alnum40:high>>',
      signOptions: { expiresIn: '15m' },
    }),
  ],
})
export class AuthModule {}
