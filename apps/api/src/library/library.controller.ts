import { Controller, Get } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { LibraryService } from './library.service';

@Controller()
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('backgrounds')
  backgrounds(@CurrentUser() user: AuthUser) {
    return this.library.backgrounds(user);
  }

  @Get('caption-styles')
  captionStyles(@CurrentUser() user: AuthUser) {
    return this.library.captionPresets(user);
  }
}
