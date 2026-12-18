import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ActionsService } from './actions.service';

@Controller('actions')
export class ActionsController {
  constructor(private readonly actions: ActionsService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.actions.list(status);
  }

  /** The one and only path that executes a heavy action. */
  @Post(':id/approve')
  approve(@Param('id') id: string) {
    return this.actions.approve(id);
  }

  @Post(':id/reject')
  reject(@Param('id') id: string) {
    return this.actions.reject(id);
  }
}
